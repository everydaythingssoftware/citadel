use std::{path::Path, sync::Arc};

use citadel_core::http::{HttpBody, HttpClient, HttpFuture, HttpMethod, HttpRequest, HttpResponse};
use libcalibre::{Book, Library};
use serde_json::{json, Value};

const USERNAME: &str = "sample-reader";
const ACCOUNT_ID: i32 = 1;
const LISTS_PAGE_SIZE: i32 = 100;
const STATUSES: [(i32, &str, &str); 6] = [
    (1, "want-to-read", "Want to Read"),
    (2, "currently-reading", "Currently Reading"),
    (3, "read", "Read"),
    (4, "paused", "Paused"),
    (5, "did-not-finish", "Did Not Finish"),
    (6, "ignored", "Ignored"),
];
const LISTS: [(i32, &str, &str); 2] = [
    (77, "Favourites", "favourites"),
    (78, "Sci-fi and fantasy", "sci-fi-and-fantasy"),
];

#[derive(Clone)]
struct FakeBook {
    id: i32,
    title: String,
    authors: Vec<String>,
    slug: Option<String>,
    isbn: Option<String>,
    asin: Option<String>,
}

impl FakeBook {
    fn extra(id: i32, title: &str, author: &str, slug: &str, isbn: &str) -> Self {
        Self {
            id,
            title: title.to_string(),
            authors: vec![author.to_string()],
            slug: Some(slug.to_string()),
            isbn: Some(isbn.to_string()),
            asin: None,
        }
    }

    fn json(&self, edition_id: i32) -> Value {
        let mut editions = Vec::new();
        if self.isbn.is_some() || self.asin.is_some() {
            editions.push(json!({
                "id": edition_id,
                "isbn_10": null,
                "isbn_13": self.isbn,
                "asin": self.asin,
            }));
        }
        let edition = editions.first().cloned();
        json!({
            "id": self.id,
            "title": self.title,
            "slug": self.slug,
            "contributions": self.authors.iter().map(|name| json!({"author": {"name": name}})).collect::<Vec<_>>(),
            "book_mappings": [],
            "editions": editions,
            "edition": edition,
        })
    }

    fn search_document(&self) -> Value {
        let isbns: Vec<&str> = self.isbn.iter().map(String::as_str).collect();
        // Synthetic dev IDs collide with real Hardcover book IDs; use the slug
        // so stored identifiers and external links point at the right book.
        let provider_id = self.slug.clone().unwrap_or_else(|| self.id.to_string());
        json!({
            "id": provider_id,
            "title": self.title,
            "slug": self.slug,
            "description": null,
            "release_year": null,
            "isbns": isbns,
            "image": null,
            "contributions": self.authors.iter().map(|name| json!({"author": {"name": name}})).collect::<Vec<_>>(),
            "genres": [],
        })
    }
}

struct FakeLibrary {
    books: Vec<FakeBook>,
    extras: Vec<FakeBook>,
}

impl FakeLibrary {
    fn load(path: &Path) -> Self {
        let mut books = Vec::new();
        if let Ok(mut library) = Library::open_read_only(path) {
            if let Ok(mut raw) = library.books() {
                raw.sort_by_key(|book| book.id.0);
                for (index, book) in raw.into_iter().enumerate() {
                    books.push(fake_book(index, &book));
                }
            }
        }
        let extras = vec![
            FakeBook::extra(
                9001,
                "Predictably Irrational",
                "Dan Ariely",
                "predictably-irrational",
                "9780061353239",
            ),
            FakeBook::extra(
                9002,
                "American War",
                "Omar El Akkad",
                "american-war",
                "9780451493583",
            ),
            FakeBook::extra(
                9003,
                "The Overstory",
                "Richard Powers",
                "the-overstory",
                "9780393635522",
            ),
            FakeBook::extra(
                9004,
                "Educated",
                "Tara Westover",
                "educated",
                "9780399590504",
            ),
            FakeBook::extra(
                9005,
                "Sapiens",
                "Yuval Noah Harari",
                "sapiens",
                "9780062316097",
            ),
        ];
        Self { books, extras }
    }

    fn status_entries(&self, status_id: i32) -> Vec<Value> {
        let mut rows = Vec::new();
        let extra_cycle = ((status_id - 1).rem_euclid(5)) as usize;
        for (index, book) in self.books.iter().enumerate() {
            if (index % 6) as i32 == status_id - 1 {
                rows.push(status_row(
                    book,
                    1000 + status_id * 10_000 + index as i32,
                    None,
                ));
            }
        }
        for offset in 0..2 {
            let extra = &self.extras[(extra_cycle + offset) % self.extras.len()];
            rows.push(status_row(
                extra,
                5000 + status_id * 100 + offset as i32,
                None,
            ));
        }
        rows
    }

    fn list_entries(&self, list_id: i32) -> Vec<Value> {
        let mut rows = Vec::new();
        for (index, book) in self.books.iter().enumerate() {
            let included = match list_id {
                77 => index % 4 == 0,
                78 => index % 3 == 1,
                _ => false,
            };
            if included {
                rows.push(list_row(
                    book,
                    7000 + list_id * 1000 + index as i32,
                    rows.len() as i32,
                ));
            }
        }
        let extras: &[usize] = if list_id == 77 { &[0, 1] } else { &[2, 3] };
        for (offset, extra_index) in extras.iter().enumerate() {
            let extra = &self.extras[*extra_index];
            rows.push(list_row(
                extra,
                8000 + list_id * 100 + offset as i32,
                rows.len() as i32,
            ));
        }
        rows
    }

    fn search_hits(&self, query: &str) -> Vec<Value> {
        let tokens: Vec<String> = query
            .split_whitespace()
            .map(|token| token.to_ascii_lowercase())
            .collect();
        if tokens.is_empty() {
            return Vec::new();
        }
        self.books
            .iter()
            .chain(self.extras.iter())
            .filter(|book| {
                let haystack = format!(
                    "{} {} {} {}",
                    book.title,
                    book.authors.join(" "),
                    book.slug.as_deref().unwrap_or_default(),
                    book.isbn.as_deref().unwrap_or_default(),
                )
                .to_ascii_lowercase();
                tokens.iter().all(|token| haystack.contains(token))
            })
            .take(20)
            .map(|book| json!({"document": book.search_document()}))
            .collect()
    }
}

fn slugify(title: &str) -> String {
    title
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

fn fake_book(index: usize, book: &Book) -> FakeBook {
    let mut hardcover_slug = None;
    let mut asin = None;
    let mut isbn = None;
    for identifier in &book.identifiers {
        match identifier.label.to_ascii_lowercase().as_str() {
            "hardcover" if hardcover_slug.is_none() => {
                hardcover_slug = Some(identifier.value.clone());
            }
            "asin" | "amazon" | "mobi-asin" if asin.is_none() => {
                asin = Some(identifier.value.clone());
            }
            "isbn" if isbn.is_none() => isbn = Some(identifier.value.clone()),
            _ => {}
        }
    }
    let (slug, isbn, asin) = if hardcover_slug.is_some() {
        (hardcover_slug, None, None)
    } else if asin.is_some() {
        (Some(slugify(&book.title)), None, asin)
    } else {
        (Some(slugify(&book.title)), isbn, None)
    };
    FakeBook {
        id: 10_000 + index as i32,
        title: book.title.clone(),
        authors: book
            .authors
            .iter()
            .map(|author| author.name.clone())
            .collect(),
        slug,
        isbn,
        asin,
    }
}

fn status_row(book: &FakeBook, row_id: i32, _position: Option<i32>) -> Value {
    let edition_id = row_id + 100_000;
    let book_json = book.json(edition_id);
    let edition = book_json["edition"].clone();
    json!({
        "id": row_id,
        "edition_id": book.isbn.as_ref().or(book.asin.as_ref()).map(|_| edition_id),
        "date_added": "2026-12-01",
        "created_at": "2026-12-01T10:00:00Z",
        "book": book_json,
        "edition": if edition.is_null() { Value::Null } else { edition },
    })
}

fn list_row(book: &FakeBook, row_id: i32, position: i32) -> Value {
    let edition_id = row_id + 100_000;
    let book_json = book.json(edition_id);
    let edition = book_json["edition"].clone();
    json!({
        "id": row_id,
        "edition_id": book.isbn.as_ref().or(book.asin.as_ref()).map(|_| edition_id),
        "position": position,
        "date_added": "2026-12-01T10:00:00Z",
        "created_at": "2026-12-01T10:00:00Z",
        "book": book_json,
        "edition": if edition.is_null() { Value::Null } else { edition },
    })
}

pub struct FakeHardcoverHttp {
    library: Arc<FakeLibrary>,
    real: Arc<dyn HttpClient>,
}

impl FakeHardcoverHttp {
    pub fn new(real: Arc<dyn HttpClient>, library_path: &Path) -> Self {
        Self {
            library: Arc::new(FakeLibrary::load(library_path)),
            real,
        }
    }

    fn answer(&self, body: &[u8]) -> Value {
        let body: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
        let query = body["query"].as_str().unwrap_or_default();
        let variables = &body["variables"];
        if query.contains("SearchBooks") {
            let search_query = variables["query"].as_str().unwrap_or_default();
            let hits = self.library.search_hits(search_query);
            let ids: Vec<Value> = hits
                .iter()
                .map(|hit| hit["document"]["id"].clone())
                .collect();
            return json!({"data": {"search": {"ids": ids, "results": {"hits": hits}}}});
        }
        if query.contains("HardcoverAccountAndStatuses") {
            let statuses: Vec<_> = STATUSES
                .iter()
                .map(|(id, slug, status)| json!({"id": id, "slug": slug, "status": status}))
                .collect();
            return json!({
                "data": {
                    "me": [{"id": ACCOUNT_ID, "username": USERNAME}],
                    "user_book_statuses": statuses,
                }
            });
        }
        if query.contains("HardcoverLists") {
            let offset = variables["offset"].as_i64().unwrap_or(0) as usize;
            let limit = variables["limit"]
                .as_i64()
                .unwrap_or(LISTS_PAGE_SIZE as i64) as usize;
            let lists: Vec<_> = LISTS
                .iter()
                .map(|(id, name, slug)| {
                    let count = match *id {
                        77 => {
                            self.library
                                .books
                                .iter()
                                .enumerate()
                                .filter(|(i, _)| i % 4 == 0)
                                .count()
                                + 2
                        }
                        78 => {
                            self.library
                                .books
                                .iter()
                                .enumerate()
                                .filter(|(i, _)| i % 3 == 1)
                                .count()
                                + 2
                        }
                        _ => 0,
                    };
                    json!({
                        "id": id,
                        "name": name,
                        "books_count": count,
                        "slug": slug,
                        "updated_at": "2026-12-01T10:00:00Z",
                    })
                })
                .skip(offset)
                .take(limit)
                .collect();
            return json!({"data": {"lists": lists}});
        }
        if query.contains("HardcoverStatusEntries") {
            let status_id = variables["statusId"].as_i64().unwrap_or(1) as i32;
            let offset = variables["offset"].as_i64().unwrap_or(0) as usize;
            let limit = variables["limit"].as_i64().unwrap_or(1000) as usize;
            let rows = self.library.status_entries(status_id);
            let page: Vec<_> = rows.into_iter().skip(offset).take(limit).collect();
            return json!({"data": {"user_books": page}});
        }
        if query.contains("HardcoverListEntries") {
            let list_id = variables["listId"].as_i64().unwrap_or(77) as i32;
            let offset = variables["offset"].as_i64().unwrap_or(0) as usize;
            let limit = variables["limit"].as_i64().unwrap_or(1000) as usize;
            let rows = self.library.list_entries(list_id);
            let page: Vec<_> = rows.into_iter().skip(offset).take(limit).collect();
            return json!({"data": {"list_books": page}});
        }
        if query.contains("HardcoverMe") || (query.contains("me") && !query.contains("statuses")) {
            return json!({"data": {"me": [{"id": ACCOUNT_ID, "username": USERNAME}]}});
        }
        json!({"data": {}})
    }
}

struct FakeBody(Option<Vec<u8>>);

impl HttpBody for FakeBody {
    fn chunk(&mut self) -> HttpFuture<'_, Option<Vec<u8>>> {
        let chunk = self.0.take().filter(|bytes| !bytes.is_empty());
        Box::pin(async move { Ok(chunk) })
    }
}

impl HttpClient for FakeHardcoverHttp {
    fn send(&self, request: HttpRequest) -> HttpFuture<'static, HttpResponse> {
        if request.url.contains("api.hardcover.app") {
            let body = match request.method {
                HttpMethod::Post => request.body.as_deref().unwrap_or_default(),
                HttpMethod::Get => &[],
            };
            let answer = self.answer(body);
            let bytes = serde_json::to_vec(&answer).unwrap_or_default();
            return Box::pin(async move {
                Ok(HttpResponse {
                    status: 200,
                    headers: vec![("content-type".to_string(), "application/json".to_string())],
                    body: Box::new(FakeBody(Some(bytes))),
                })
            });
        }
        self.real.send(request)
    }
}

pub fn is_enabled() -> bool {
    std::env::var("CITADEL_DEV_FAKE_HARDCOVER").as_deref() == Ok("1")
        && std::env::var("CITADEL_DEV_LIBRARY_PATH")
            .ok()
            .is_some_and(|path| !path.trim().is_empty())
}

pub fn fake_key() -> &'static str {
    "dev-fake-hardcover"
}

pub fn fake_account_name() -> &'static str {
    USERNAME
}

#[cfg(test)]
mod tests {
    use super::*;
    use citadel_core::contracts::{FeedKind, FeedRef, IdentifierKind, ReadingStatus};
    use citadel_metadata::{ClientOptions, Endpoints, MetadataClient};
    use libcalibre::BookAdd;

    fn sample_library(directory: &Path) -> String {
        let path = directory.join("library");
        std::fs::create_dir_all(&path).unwrap();
        let mut library = Library::create_library_at(&path).unwrap();
        let book = |title: &str, identifiers: &[(&str, &str)]| BookAdd {
            title: title.to_string(),
            author_names: vec!["Sample Author".into()],
            tags: None,
            series: None,
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: identifiers
                .iter()
                .map(|(label, value)| (label.to_string(), value.to_string()))
                .collect(),
            language: None,
            file_paths: Vec::new(),
        };
        library
            .add_book(book("Book One", &[("isbn", "9780000000002")]))
            .unwrap();
        library
            .add_book(book(
                "The Sign of the Four",
                &[
                    ("isbn", "9780000000019"),
                    ("hardcover", "the-sign-of-the-four"),
                ],
            ))
            .unwrap();
        library
            .add_book(book(
                "Asin Book",
                &[("isbn", "9780000000026"), ("asin", "B00FIXTUR1")],
            ))
            .unwrap();
        path.to_string_lossy().into_owned()
    }

    fn client(path: &Path) -> MetadataClient {
        MetadataClient::with_endpoints(
            ClientOptions {
                version: "test".into(),
                ..ClientOptions::default()
            },
            Endpoints::default(),
            Arc::new(FakeHardcoverHttp::new(
                Arc::new(citadel_host::ReqwestHttp::new()),
                path,
            )),
        )
        .unwrap()
    }

    #[tokio::test]
    async fn fake_hardcover_serves_metadata_search_results_from_the_sample_library() {
        let directory = tempfile::tempdir().unwrap();
        let library_path = sample_library(directory.path());
        let client = client(Path::new(&library_path));
        let results = client
            .search(
                citadel_metadata::MetadataProvider::Hardcover,
                "The Sign of the Four",
                Some("dev-fake-hardcover"),
            )
            .await
            .unwrap();
        assert_eq!(results.len(), 1);
        let found = &results[0];
        assert_eq!(found.title, "The Sign of the Four");
        assert_eq!(found.provider_id, "the-sign-of-the-four");
        assert_eq!(found.slug.as_deref(), Some("the-sign-of-the-four"));
        assert_eq!(found.authors, ["Sample Author"]);

        let by_isbn = client
            .by_isbn(
                citadel_metadata::MetadataProvider::Hardcover,
                "9780000000002",
                Some("dev-fake-hardcover"),
            )
            .await
            .unwrap();
        assert_eq!(by_isbn.len(), 1);
        assert_eq!(by_isbn[0].title, "Book One");
        assert_eq!(by_isbn[0].provider_id, "book-one");
    }

    #[tokio::test]
    async fn fake_hardcover_serves_sample_reader_feeds_and_library_matches() {
        let directory = tempfile::tempdir().unwrap();
        let library_path = sample_library(directory.path());
        let client = client(Path::new(&library_path));

        assert_eq!(
            client
                .test(
                    citadel_metadata::MetadataProvider::Hardcover,
                    Some("dev-fake-hardcover")
                )
                .await
                .unwrap()
                .as_deref(),
            Some("sample-reader")
        );
        let feeds = client
            .hardcover_list_feeds(Some("dev-fake-hardcover"))
            .await
            .unwrap();
        assert_eq!(feeds.len(), 8);
        let statuses: Vec<_> = feeds
            .iter()
            .filter(|feed| matches!(feed.kind, FeedKind::ReadingStatus(_)))
            .map(|feed| feed.name.as_str())
            .collect();
        assert_eq!(
            statuses,
            [
                "Want to read",
                "Currently reading",
                "Read",
                "Paused",
                "Did not finish",
                "Ignored"
            ]
        );
        let lists: Vec<_> = feeds
            .iter()
            .filter(|feed| matches!(feed.kind, FeedKind::List))
            .map(|feed| feed.name.as_str())
            .collect();
        assert_eq!(lists, ["Favourites", "Sci-fi and fantasy"]);

        let status_entries = |id: i32, reading: ReadingStatus| {
            let client = &client;
            async move {
                client
                    .hardcover_feed_entries(
                        Some("dev-fake-hardcover"),
                        &FeedRef {
                            id: format!("status:{id}"),
                            kind: FeedKind::ReadingStatus(reading),
                        },
                        citadel_metadata::FeedFetchOptions::default(),
                    )
                    .await
                    .unwrap()
            }
        };
        let want = status_entries(1, ReadingStatus::WantToRead).await;
        let matching = want.iter().find(|entry| entry.title == "Book One").unwrap();
        assert!(matching.identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::Isbn && identifier.value == "9780000000002"
        }));
        assert!(want
            .iter()
            .any(|entry| entry.title == "Predictably Irrational"));

        let current = status_entries(2, ReadingStatus::CurrentlyReading).await;
        let slug_match = current
            .iter()
            .find(|entry| entry.title == "The Sign of the Four")
            .unwrap();
        assert!(slug_match.identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::HardcoverSlug
                && identifier.value == "the-sign-of-the-four"
        }));
        assert!(!slug_match
            .identifiers
            .iter()
            .any(|identifier| identifier.kind == IdentifierKind::Isbn));

        let read = status_entries(3, ReadingStatus::Read).await;
        let asin_match = read
            .iter()
            .find(|entry| entry.title == "Asin Book")
            .unwrap();
        assert!(asin_match.identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::Asin && identifier.value == "B00FIXTUR1"
        }));
        assert!(!asin_match
            .identifiers
            .iter()
            .any(|identifier| identifier.kind == IdentifierKind::Isbn));
    }
}
