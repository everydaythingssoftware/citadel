//! Identifier-only matching between source feed entries and a Calibre
//! library, following ADR 0023. Titles and authors are never considered.
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    path::Path,
};

use crate::contracts::sources::{FeedEntry, Identifier, IdentifierKind};

pub type LibraryBookIdentifiers = (String, Vec<(String, String)>);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MatchedBook {
    pub book_id: String,
    pub kinds: Vec<IdentifierKind>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EntryMatch {
    pub entry_id: String,
    pub books: Vec<MatchedBook>,
}

impl EntryMatch {
    pub fn book_ids(&self) -> impl Iterator<Item = &str> {
        self.books.iter().map(|book| book.book_id.as_str())
    }

    pub fn matched_kinds(&self) -> Vec<IdentifierKind> {
        let kinds: BTreeSet<IdentifierKind> = self
            .books
            .iter()
            .flat_map(|book| book.kinds.iter().copied())
            .collect();
        kinds.into_iter().collect()
    }

    pub fn is_empty(&self) -> bool {
        self.books.is_empty()
    }
}

#[derive(Clone, Debug, Default)]
pub struct LibraryIndex {
    hardcover: HashMap<String, BTreeSet<String>>,
    isbn: HashMap<String, BTreeSet<String>>,
    asin: HashMap<String, BTreeSet<String>>,
    goodreads: HashMap<String, BTreeSet<String>>,
    openlibrary: HashMap<String, BTreeSet<String>>,
}

impl LibraryIndex {
    pub fn new(books: &[LibraryBookIdentifiers]) -> Self {
        let mut index = Self::default();
        for (book_id, identifiers) in books {
            for (label, value) in identifiers {
                index.add_library_identifier(book_id, label, value);
            }
        }
        index
    }

    fn add_library_identifier(&mut self, book_id: &str, label: &str, value: &str) {
        match label.trim().to_ascii_lowercase().as_str() {
            "hardcover" => {
                if let Some(value) = normalize_hardcover(value) {
                    insert(&mut self.hardcover, value, book_id);
                }
            }
            "isbn" => {
                if let Some(isbn) = normalize_isbn(value) {
                    insert(&mut self.isbn, isbn, book_id);
                }
            }
            "asin" | "amazon" | "mobi-asin" => {
                if let Some(isbn) = normalize_isbn(value) {
                    insert(&mut self.isbn, isbn, book_id);
                }
                if let Some(asin) = normalize_asin(value) {
                    insert(&mut self.asin, asin, book_id);
                }
            }
            "goodreads" => {
                let value = value.trim();
                if !value.is_empty() {
                    insert(&mut self.goodreads, value.to_string(), book_id);
                }
            }
            "openlibrary" | "olid" => {
                if let Some(olid) = normalize_openlibrary(value) {
                    insert(&mut self.openlibrary, olid, book_id);
                }
            }
            _ => {}
        }
    }

    pub fn match_entry(&self, entry: &FeedEntry) -> EntryMatch {
        let mut matched: BTreeMap<String, BTreeSet<IdentifierKind>> = BTreeMap::new();
        for identifier in &entry.identifiers {
            self.match_identifier(identifier, &mut matched);
        }
        EntryMatch {
            entry_id: entry.id.clone(),
            books: matched
                .into_iter()
                .map(|(book_id, kinds)| MatchedBook {
                    book_id,
                    kinds: kinds.into_iter().collect(),
                })
                .collect(),
        }
    }

    pub fn match_entries(&self, entries: &[FeedEntry]) -> Vec<EntryMatch> {
        entries
            .iter()
            .map(|entry| self.match_entry(entry))
            .collect()
    }

    pub(crate) fn match_identifier(
        &self,
        identifier: &Identifier,
        matched: &mut BTreeMap<String, BTreeSet<IdentifierKind>>,
    ) {
        let value = identifier.value.as_str();
        match identifier.kind {
            IdentifierKind::HardcoverSlug => {
                if let Some(slug) = normalize_hardcover(value) {
                    collect(&self.hardcover, &slug, identifier.kind, matched);
                }
            }
            IdentifierKind::HardcoverId => {
                let id = value.trim();
                if !id.is_empty() {
                    collect(&self.hardcover, id, identifier.kind, matched);
                }
            }
            IdentifierKind::HardcoverEditionId => {}
            IdentifierKind::Isbn => {
                if let Some(isbn) = normalize_isbn(value) {
                    collect(&self.isbn, &isbn, identifier.kind, matched);
                }
            }
            IdentifierKind::Asin => {
                if let Some(isbn) = normalize_isbn(value) {
                    collect(&self.isbn, &isbn, identifier.kind, matched);
                }
                if let Some(asin) = normalize_asin(value) {
                    collect(&self.asin, &asin, identifier.kind, matched);
                }
            }
            IdentifierKind::Goodreads => {
                let id = value.trim();
                if !id.is_empty() {
                    collect(&self.goodreads, id, identifier.kind, matched);
                }
            }
            IdentifierKind::OpenLibrary => {
                if let Some(olid) = normalize_openlibrary(value) {
                    collect(&self.openlibrary, &olid, identifier.kind, matched);
                }
            }
        }
    }
}

pub fn match_entries(entries: &[FeedEntry], books: &[LibraryBookIdentifiers]) -> Vec<EntryMatch> {
    LibraryIndex::new(books).match_entries(entries)
}

pub fn load_library_identifiers(
    library_root: impl AsRef<Path>,
) -> Result<Vec<LibraryBookIdentifiers>, libcalibre::CalibreError> {
    let mut library = libcalibre::Library::open_read_only(library_root)?;
    Ok(library
        .all_book_identifiers()?
        .into_iter()
        .map(|(book_id, identifiers)| {
            (
                book_id.as_i32().to_string(),
                identifiers
                    .into_iter()
                    .map(|identifier| (identifier.label, identifier.value))
                    .collect(),
            )
        })
        .collect())
}

pub fn normalize_isbn(value: &str) -> Option<String> {
    let cleaned: String = value
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if cleaned.len() == 10 {
        let bytes = cleaned.as_bytes();
        if !bytes[..9].iter().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let check10 = match bytes[9] {
            b'X' => 10,
            c if c.is_ascii_digit() => u32::from(c - b'0'),
            _ => return None,
        };
        let sum10: u32 = bytes[..9]
            .iter()
            .enumerate()
            .map(|(i, b)| (10 - i as u32) * u32::from(b - b'0'))
            .sum::<u32>()
            + check10;
        if !sum10.is_multiple_of(11) {
            return None;
        }
        let mut isbn13 = format!("978{}", &cleaned[..9]);
        let sum13: u32 = isbn13
            .chars()
            .enumerate()
            .map(|(i, c)| c.to_digit(10).unwrap_or(0) * if i % 2 == 0 { 1 } else { 3 })
            .sum();
        let check13 = (10 - (sum13 % 10)) % 10;
        isbn13.push(char::from_digit(check13, 10)?);
        Some(isbn13)
    } else if cleaned.len() == 13 && cleaned.bytes().all(|b| b.is_ascii_digit()) {
        let sum13: u32 = cleaned
            .chars()
            .enumerate()
            .map(|(i, c)| c.to_digit(10).unwrap_or(0) * if i % 2 == 0 { 1 } else { 3 })
            .sum();
        if !sum13.is_multiple_of(10) {
            return None;
        }
        Some(cleaned)
    } else {
        None
    }
}

pub fn normalize_openlibrary(value: &str) -> Option<String> {
    let trimmed = value.trim().trim_matches('/');
    let last = trimmed.rsplit('/').next().unwrap_or("");
    let last = last.to_ascii_uppercase();
    (!last.is_empty()).then_some(last)
}

fn normalize_hardcover(value: &str) -> Option<String> {
    let value = value.trim().to_ascii_lowercase();
    (!value.is_empty()).then_some(value)
}

fn normalize_asin(value: &str) -> Option<String> {
    let value = value.trim().to_ascii_uppercase();
    let bytes = value.as_bytes();
    (bytes.len() == 10 && bytes[0] == b'B' && bytes.iter().all(u8::is_ascii_alphanumeric))
        .then_some(value)
}

fn insert(index: &mut HashMap<String, BTreeSet<String>>, key: String, book_id: &str) {
    if key.is_empty() {
        return;
    }
    index.entry(key).or_default().insert(book_id.to_string());
}

fn collect(
    index: &HashMap<String, BTreeSet<String>>,
    key: &str,
    kind: IdentifierKind,
    matched: &mut BTreeMap<String, BTreeSet<IdentifierKind>>,
) {
    if let Some(books) = index.get(key) {
        for book_id in books {
            matched.entry(book_id.clone()).or_default().insert(kind);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contracts::sources::Identifier;

    fn entry(
        id: &str,
        title: &str,
        authors: &[&str],
        identifiers: &[(IdentifierKind, &str)],
    ) -> FeedEntry {
        FeedEntry {
            id: id.to_string(),
            title: title.to_string(),
            authors: authors.iter().map(|author| author.to_string()).collect(),
            identifiers: identifiers
                .iter()
                .map(|(kind, value)| Identifier {
                    kind: *kind,
                    value: value.to_string(),
                })
                .collect(),
            added_at: None,
            position: None,
            web_url: None,
        }
    }

    fn book(id: &str, identifiers: &[(&str, &str)]) -> LibraryBookIdentifiers {
        (
            id.to_string(),
            identifiers
                .iter()
                .map(|(label, value)| (label.to_string(), value.to_string()))
                .collect(),
        )
    }

    #[test]
    fn isbn_10_and_13_normalise_to_isbn_13_and_validate_checksums() {
        assert_eq!(
            normalize_isbn("0-316-55634-3").as_deref(),
            Some("9780316556347")
        );
        assert_eq!(
            normalize_isbn(" 978 0 316 55634 7 ").as_deref(),
            Some("9780316556347")
        );
        assert_eq!(normalize_isbn("9780316556348"), None);
        assert_eq!(normalize_isbn("0-316-55634-4"), None);
        assert_eq!(normalize_isbn("not-an-isbn"), None);

        let library = vec![
            book("155", &[("isbn", "978-0-316-55633-0")]),
            book("1", &[("isbn", "0-596-52068-9")]),
        ];
        let entries = vec![
            entry(
                "1",
                "Circe",
                &["Madeline Miller"],
                &[(IdentifierKind::Isbn, "0316556343")],
            ),
            entry(
                "2",
                "Same ISBN-13",
                &[],
                &[(IdentifierKind::Isbn, "9780316556330")],
            ),
            entry(
                "3",
                "ISBN-10 match",
                &[],
                &[(IdentifierKind::Isbn, "0596520689")],
            ),
            entry(
                "4",
                "Invalid checksum",
                &[],
                &[(IdentifierKind::Isbn, "9780316556348")],
            ),
        ];
        let matches = match_entries(&entries, &library);
        assert!(matches[0].is_empty(), "Circe different edition must miss");
        assert_eq!(matches[1].book_ids().collect::<Vec<_>>(), ["155"]);
        assert_eq!(matches[2].book_ids().collect::<Vec<_>>(), ["1"]);
        assert_eq!(matches[2].matched_kinds(), [IdentifierKind::Isbn]);
        assert!(matches[3].is_empty());
    }

    #[test]
    fn hardcover_slug_and_id_match_hardcover_identifiers() {
        let library = vec![
            book("10", &[("hardcover", "mickey7")]),
            book("20", &[("hardcover", "12345")]),
        ];
        let entries = vec![
            entry(
                "1",
                "Mickey7",
                &[],
                &[(IdentifierKind::HardcoverSlug, "mickey7")],
            ),
            entry(
                "2",
                "Numeric",
                &[],
                &[(IdentifierKind::HardcoverId, "12345")],
            ),
            entry(
                "3",
                "Numeric id against slug only",
                &[],
                &[(IdentifierKind::HardcoverId, "12345")],
            ),
        ];
        let matches = match_entries(&entries, &library);
        assert_eq!(matches[0].book_ids().collect::<Vec<_>>(), ["10"]);
        assert_eq!(matches[0].matched_kinds(), [IdentifierKind::HardcoverSlug]);
        assert_eq!(matches[1].book_ids().collect::<Vec<_>>(), ["20"]);
        assert_eq!(matches[1].matched_kinds(), [IdentifierKind::HardcoverId]);
        assert!(matches[2]
            .matched_kinds()
            .contains(&IdentifierKind::HardcoverId));
    }

    #[test]
    fn asins_match_asin_amazon_and_mobi_asin_labels_and_amazon_isbns_match_isbns() {
        let library = vec![
            book("1", &[("asin", "B0DWV9LTTG")]),
            book("2", &[("amazon", "B0ABC12345")]),
            book("3", &[("mobi-asin", "b0def67890")]),
            book("4", &[("amazon", "0316556343")]),
            book(
                "5",
                &[("mobi-asin", "550e8400-e29b-41d4-a716-446655440000")],
            ),
        ];
        let entries = vec![
            entry("1", "", &[], &[(IdentifierKind::Asin, "B0DWV9LTTG")]),
            entry("2", "", &[], &[(IdentifierKind::Asin, "B0ABC12345")]),
            entry("3", "", &[], &[(IdentifierKind::Asin, "B0DEF67890")]),
            entry("4", "", &[], &[(IdentifierKind::Isbn, "9780316556347")]),
            entry("5", "", &[], &[(IdentifierKind::Asin, "B000000000")]),
        ];
        let matches = match_entries(&entries, &library);
        assert_eq!(matches[0].book_ids().collect::<Vec<_>>(), ["1"]);
        assert_eq!(matches[1].book_ids().collect::<Vec<_>>(), ["2"]);
        assert_eq!(matches[2].book_ids().collect::<Vec<_>>(), ["3"]);
        assert_eq!(matches[3].book_ids().collect::<Vec<_>>(), ["4"]);
        assert_eq!(matches[3].matched_kinds(), [IdentifierKind::Isbn]);
        assert!(matches[4].is_empty(), "UUIDs and non-ASINs are ignored");
    }

    #[test]
    fn goodreads_and_open_library_identifiers_match_with_prefixes_stripped() {
        let library = vec![
            book("1", &[("goodreads", "36667521")]),
            book("2", &[("openlibrary", "/books/OL123M")]),
            book("3", &[("olid", "OL456W")]),
        ];
        let entries = vec![
            entry("1", "", &[], &[(IdentifierKind::Goodreads, "36667521")]),
            entry(
                "2",
                "",
                &[],
                &[(IdentifierKind::OpenLibrary, "/works/OL123M")],
            ),
            entry(
                "3",
                "",
                &[],
                &[(IdentifierKind::OpenLibrary, "works/ol456w/")],
            ),
            entry(
                "4",
                "",
                &[],
                &[(IdentifierKind::OpenLibrary, "/books/OL999M")],
            ),
        ];
        let matches = match_entries(&entries, &library);
        assert_eq!(matches[0].book_ids().collect::<Vec<_>>(), ["1"]);
        assert_eq!(matches[1].book_ids().collect::<Vec<_>>(), ["2"]);
        assert_eq!(matches[2].book_ids().collect::<Vec<_>>(), ["3"]);
        assert!(matches[3].is_empty());
    }

    #[test]
    fn title_and_author_never_match() {
        let library = vec![book("1", &[("isbn", "9780316556330")])];
        let entries = vec![entry("1", "Circe", &["Madeline Miller"], &[])];
        let matches = match_entries(&entries, &library);
        assert!(matches[0].is_empty());
    }

    #[test]
    fn one_entry_can_match_several_books_by_different_identifiers() {
        let library = vec![
            book("335", &[("hardcover", "enders-game")]),
            book(
                "160",
                &[("isbn", "9780812550702"), ("amazon", "B0036F9H6O")],
            ),
        ];
        let entries = vec![entry(
            "1",
            "Ender's Game",
            &["Orson Scott Card"],
            &[
                (IdentifierKind::HardcoverSlug, "enders-game"),
                (IdentifierKind::Isbn, "0812550706"),
                (IdentifierKind::Asin, "B0036F9H6O"),
            ],
        )];
        let matches = match_entries(&entries, &library);
        assert_eq!(matches[0].book_ids().collect::<Vec<_>>(), ["160", "335"]);
        let by_book: BTreeMap<_, _> = matches[0]
            .books
            .iter()
            .map(|book| (book.book_id.as_str(), book.kinds.clone()))
            .collect();
        assert_eq!(by_book["335"], vec![IdentifierKind::HardcoverSlug]);
        assert_eq!(
            by_book["160"],
            vec![IdentifierKind::Isbn, IdentifierKind::Asin]
        );
        assert_eq!(
            matches[0].matched_kinds(),
            vec![
                IdentifierKind::HardcoverSlug,
                IdentifierKind::Isbn,
                IdentifierKind::Asin
            ]
        );
    }

    #[test]
    fn several_entries_can_match_the_same_book_and_edition_id_never_matches() {
        let library = vec![book("294", &[("hardcover", "zero-to-production")])];
        let entries = vec![
            entry(
                "1",
                "",
                &[],
                &[(IdentifierKind::HardcoverSlug, "zero-to-production")],
            ),
            entry(
                "2",
                "",
                &[],
                &[(IdentifierKind::HardcoverSlug, "zero-to-production")],
            ),
            entry(
                "3",
                "",
                &[],
                &[(IdentifierKind::HardcoverEditionId, "12345")],
            ),
        ];
        let matches = match_entries(&entries, &library);
        assert_eq!(matches[0].book_ids().collect::<Vec<_>>(), ["294"]);
        assert_eq!(matches[1].book_ids().collect::<Vec<_>>(), ["294"]);
        assert!(matches[2].is_empty());
    }

    #[test]
    fn book_without_identifiers_never_matches() {
        let library = vec![book("148", &[])];
        let entries = vec![entry(
            "1",
            "American War",
            &["Omar El Akkad"],
            &[
                (IdentifierKind::Asin, "B0DWV9LTTG"),
                (IdentifierKind::Goodreads, "36667521"),
                (IdentifierKind::OpenLibrary, "/works/OL123W"),
            ],
        )];
        let matches = match_entries(&entries, &library);
        assert!(matches[0].is_empty());
    }

    #[test]
    fn library_loader_reads_identifiers_read_only() {
        let directory = tempfile::tempdir().unwrap();
        let mut library = libcalibre::Library::create_library_at(directory.path()).unwrap();
        let book = library
            .add_book(libcalibre::BookAdd {
                title: "Loaded".into(),
                author_names: vec!["Author".into()],
                tags: None,
                series: None,
                series_index: None,
                publisher: None,
                publication_date: None,
                rating: None,
                description: None,
                identifiers: [
                    ("isbn".to_string(), "9780316556347".to_string()),
                    ("hardcover".to_string(), "circe".to_string()),
                ]
                .into_iter()
                .collect(),
                language: None,
                file_paths: Vec::new(),
            })
            .unwrap();
        drop(library);
        let loaded = load_library_identifiers(directory.path()).unwrap();
        let identifiers: BTreeMap<_, _> = loaded.into_iter().collect();
        let book_identifiers = &identifiers[&book.id.as_i32().to_string()];
        assert!(book_identifiers.contains(&("isbn".to_string(), "9780316556347".to_string())));
        assert!(book_identifiers.contains(&("hardcover".to_string(), "circe".to_string())));
    }
}
