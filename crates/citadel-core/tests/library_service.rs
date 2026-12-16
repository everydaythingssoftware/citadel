use citadel_core::{
    contracts::{
        BookCandidate, BookListField, BookSequence, BookSortOrder, BookUpdate, FacetValue,
        LibraryBookQuery, MatchReason, ReadState,
    },
    error::LibraryErrorCode,
    filter_values::FilterValueCache,
    library::LibraryService,
    staging::{AddTo, CommitUpload},
    Actor, AssetUrlBuilder, BookFile, HttpUrlBuilder,
};
use libcalibre::{BookAdd, BookId, BookUpdate as LibraryBookUpdate, Library};

fn actor() -> Actor {
    Actor::User {
        id: "test-user".into(),
    }
}

fn fixture() -> (tempfile::TempDir, Library, String) {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path().to_str().unwrap()).unwrap();
    let source = directory.path().join("source.txt");
    std::fs::write(&source, "contract parity").unwrap();
    let id = LibraryService::new(&mut library, &AssetUrlBuilder)
        .create_book(
            &actor(),
            BookAdd {
                title: "Contract Book".into(),
                author_names: vec!["Contract Author".into()],
                tags: Some(vec!["contract".into()]),
                series: Some("Contract Series".into()),
                series_index: Some(2.0),
                publisher: Some("Contract Press".into()),
                publication_date: None,
                rating: None,
                description: None,
                identifiers: Default::default(),
                language: Some("en".into()),
                file_paths: vec![source],
            },
            None,
        )
        .unwrap();
    (directory, library, id)
}
fn query(limit: Option<u32>) -> LibraryBookQuery {
    LibraryBookQuery {
        sort: BookSortOrder::TitleAsc,
        limit,
        ..LibraryBookQuery::default()
    }
}

#[test]
fn book_queries_without_the_filter_lists_still_parse() {
    let query: LibraryBookQuery = serde_json::from_value(serde_json::json!({
        "text": null, "hide_read": true, "sort": "TitleAsc",
        "limit": 10, "offset": 0
    }))
    .unwrap();
    assert!(query.author_ids.is_empty() && query.tag_ids.is_empty());
    assert!(query.languages.is_empty());
    assert!(query.formats.is_empty());
    assert!(query.sequence.is_none());
    assert!(query.read_state.is_none());
}

#[test]
fn book_queries_read_exclusions_and_any_of() {
    let query: LibraryBookQuery = serde_json::from_value(serde_json::json!({
        "text": null, "hide_read": false, "sort": "TitleAsc", "limit": null, "offset": 0,
        "tag_ids": [1, 2], "excluded_author_ids": ["7"], "excluded_formats": ["PDF"],
        "match_any": ["Tags", "Formats"]
    }))
    .unwrap();
    assert_eq!(query.excluded_author_ids, ["7"]);
    assert_eq!(query.excluded_formats, ["PDF"]);
    assert_eq!(
        query.match_any,
        [BookListField::Tags, BookListField::Formats]
    );
    assert!(query.include_book_ids.is_empty());
    assert!(query.exclude_book_ids.is_empty());
}

#[test]
fn included_and_excluded_books_reach_the_library() {
    let (_directory, mut library, _id) = fixture();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let all = service.query_books(query(None)).unwrap();
    let first = all.items.first().unwrap().id.clone();

    let left_out = service
        .query_books(LibraryBookQuery {
            exclude_book_ids: vec![first.clone()],
            ..query(None)
        })
        .unwrap();
    assert_eq!(left_out.total, all.total - 1);

    let nothing_but = service
        .query_books(LibraryBookQuery {
            text: Some("no book is called this".to_string()),
            include_book_ids: vec![first.clone()],
            ..query(None)
        })
        .unwrap();
    assert_eq!(nothing_but.total, 1);
    assert_eq!(nothing_but.items[0].id, first);

    assert!(service
        .query_books(LibraryBookQuery {
            include_book_ids: vec!["not a number".to_string()],
            ..query(None)
        })
        .is_err());
}

#[test]
fn exclusions_and_any_of_reach_the_library() {
    let (_directory, mut library, _id) = fixture();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let cache = FilterValueCache::new();
    let tags = service.list_tags().unwrap();
    let contract = tags.iter().find(|tag| tag.name == "contract").unwrap().id;

    let excluded = service
        .query_books(LibraryBookQuery {
            excluded_tag_ids: vec![contract],
            ..query(None)
        })
        .unwrap();
    assert_eq!(excluded.total, 0);

    let either = service
        .query_books(LibraryBookQuery {
            tag_ids: vec![contract, contract + 1000],
            match_any: vec![BookListField::Tags],
            ..query(None)
        })
        .unwrap();
    assert_eq!(either.total, 1);
    let both = service
        .query_books(LibraryBookQuery {
            tag_ids: vec![contract, contract + 1000],
            ..query(None)
        })
        .unwrap();
    assert_eq!(both.total, 0);

    let not_pdf = service
        .query_book_facets(
            &cache,
            LibraryBookQuery {
                excluded_formats: vec!["pdf".into()],
                excluded_languages: vec!["fra".into()],
                ..query(None)
            },
        )
        .unwrap();
    assert_eq!(not_pdf.total, 1);

    let author = &service
        .query_book_facets(&cache, query(None))
        .unwrap()
        .authors[0];
    let without_author = service
        .query_books(LibraryBookQuery {
            excluded_author_ids: vec![author.id.clone()],
            ..query(None)
        })
        .unwrap();
    assert_eq!(without_author.total, 0);

    let bad = service.query_books(LibraryBookQuery {
        excluded_author_ids: vec!["nope".into()],
        ..query(None)
    });
    assert!(bad.is_err());
}

#[test]
fn facets_count_books_by_dimension_as_filters_combine() {
    let (_directory, mut library, _id) = fixture();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let cache = FilterValueCache::new();
    let english = service
        .query_books(LibraryBookQuery {
            languages: vec!["eng".into()],
            formats: vec!["txt".into()],
            sequence: Some(BookSequence::InSeries),
            read_state: Some(ReadState::Unread),
            ..query(None)
        })
        .unwrap();
    assert_eq!(english.total, 1);

    let facets = service
        .query_book_facets(
            &cache,
            LibraryBookQuery {
                languages: vec!["fra".into()],
                ..query(Some(0))
            },
        )
        .unwrap();
    assert_eq!(facets.total, 0);
    // French and anything else together match nothing here.
    assert!(facets.languages.is_empty());
    assert!(facets.formats.is_empty());
    assert_eq!((facets.in_series, facets.first_in_series), (0, 0));

    let facets = service.query_book_facets(&cache, query(None)).unwrap();
    assert_eq!(facets.total, 1);
    assert_eq!(
        facets.formats,
        [FacetValue {
            value: "TXT".into(),
            count: 1
        }]
    );
    assert_eq!(
        (facets.first_in_series, facets.in_series, facets.standalone),
        (0, 1, 0)
    );
    assert_eq!(facets.tags[0].name, "contract");
    let author = &facets.authors[0];
    assert_eq!((author.name.as_str(), author.count), ("Contract Author", 1));
    let by_author = service
        .query_books(LibraryBookQuery {
            author_ids: vec![author.id.clone()],
            ..query(None)
        })
        .unwrap();
    assert_eq!(by_author.total, 1);
}

#[test]
fn transports_share_book_content_and_preserve_count_only_and_unbounded_desktop_queries() {
    let (_directory, mut library, id) = fixture();
    let local = LibraryService::new(&mut library, &AssetUrlBuilder)
        .get_book(&id)
        .unwrap();
    let remote = LibraryService::new(&mut library, &HttpUrlBuilder::new(""))
        .get_book(&id)
        .unwrap();
    assert_eq!(local.id, remote.id);
    assert!(matches!(local.file_list[0], BookFile::Local(_)));
    assert!(
        matches!(&remote.file_list[0], BookFile::Remote(file) if file.url.starts_with("/api/v0/books/"))
    );
    let mut local = serde_json::to_value(local).unwrap();
    let mut remote = serde_json::to_value(remote).unwrap();
    local.as_object_mut().unwrap().remove("file_list");
    remote.as_object_mut().unwrap().remove("file_list");
    assert_eq!(local, remote);
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let count = service.query_books(query(Some(0))).unwrap();
    assert_eq!(count.total, 1);
    assert!(count.items.is_empty());
    assert_eq!(service.query_books(query(None)).unwrap().items.len(), 1);
}

#[test]
fn shared_mutation_read_state_and_genres_use_existing_library_behavior() {
    let (_directory, mut library, id) = fixture();
    let updates: BookUpdate = serde_json::from_value(serde_json::json!({
        "title": "Updated Contract", "is_read": true, "tag_list": ["updated"]
    }))
    .unwrap();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    service.update_book(&actor(), &id, updates).unwrap();
    service
        .add_genres(&actor(), &id, vec!["Speculative Fiction".into()])
        .unwrap();
    let book = service.get_book(&id).unwrap();
    assert_eq!(book.title, "Updated Contract");
    assert!(book.is_read);
    assert_eq!(book.tag_list, ["updated"]);
    assert!(service
        .list_custom_columns()
        .unwrap()
        .iter()
        .any(|column| column.label == "citadel_genres"));
    assert!(!service.get_custom_values(&id).unwrap().is_empty());
}

fn candidate(title: &str, authors: &[&str]) -> BookCandidate {
    BookCandidate {
        title: title.into(),
        author_names: authors.iter().map(|name| name.to_string()).collect(),
        identifier: None,
        language: None,
    }
}

fn commit(title: &str, add_to: AddTo) -> CommitUpload {
    serde_json::from_value::<CommitUpload>(serde_json::json!({"title": title}))
        .map(|body| CommitUpload { add_to, ..body })
        .unwrap()
}

#[test]
fn possible_duplicates_are_listed_but_never_refused() {
    let (directory, mut library, id) = fixture();
    let urls = HttpUrlBuilder::new("");
    let mut service = LibraryService::new(&mut library, &urls);
    let found = service
        .find_matches(&[
            candidate("  contract:  BOOK!", &["Author, Contract"]),
            candidate("Contract Book", &["Other Author"]),
            candidate("Contract Book", &[]),
        ])
        .unwrap();
    assert_eq!(found[0].len(), 1);
    let first = &found[0][0];
    assert_eq!(
        (first.id.as_str(), first.reason),
        (id.as_str(), MatchReason::TitleAndAuthor)
    );
    assert_eq!(first.title, "Contract Book");
    assert_eq!(first.author_names, vec!["Contract Author"]);
    assert_eq!(first.formats, vec!["TXT"]);
    assert!(first.added.is_some());
    assert!(found[1].is_empty(), "the same title by someone else");
    assert_eq!(found[2][0].reason, MatchReason::Title);

    let source = directory.path().join("again.txt");
    std::fs::write(&source, "again").unwrap();
    let again = service
        .add_staged(
            &actor(),
            commit("Contract Book", AddTo::NewBook),
            vec![source],
            None,
        )
        .unwrap();
    assert_ne!(again.id, id);
    let found = service
        .find_matches(&[candidate("Contract Book", &["Contract Author"])])
        .unwrap();
    assert_eq!(found[0].len(), 2);
}

#[test]
fn staged_files_make_one_book_or_join_an_existing_one() {
    let (directory, mut library, id) = fixture();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let file = |name: &str, contents: &str| {
        let path = directory.path().join(name);
        std::fs::write(&path, contents).unwrap();
        path
    };
    let added = service
        .add_staged(
            &actor(),
            commit("Two Formats", AddTo::NewBook),
            vec![file("two.epub", "epub"), file("two.pdf", "%PDF")],
            None,
        )
        .unwrap();
    assert_eq!(added.title, "Two Formats");
    assert_eq!(added.file_list.len(), 2);

    let existing = AddTo::ExistingBook {
        book_id: id.clone(),
    };
    let joined = service
        .add_staged(
            &actor(),
            commit("", existing.clone()),
            vec![file("more.pdf", "%PDF"), file("newer.txt", "a newer text")],
            None,
        )
        .unwrap();
    assert_eq!(joined.id, id);
    assert_eq!(joined.title, "Contract Book", "the metadata is ignored");
    let formats = service
        .find_matches(&[candidate("Contract Book", &[])])
        .unwrap();
    let mut formats = formats[0][0].formats.clone();
    formats.sort();
    assert_eq!(formats, vec!["PDF", "TXT"]);
    let BookFile::Local(text) = joined
        .file_list
        .iter()
        .find(|file| matches!(file, BookFile::Local(local) if local.path.extension().is_some_and(|e| e == "txt")))
        .unwrap()
    else {
        panic!("desktop files are local")
    };
    assert_eq!(std::fs::read_to_string(&text.path).unwrap(), "a newer text");

    let error = service
        .add_staged(
            &actor(),
            commit(
                "",
                AddTo::ExistingBook {
                    book_id: "999".into(),
                },
            ),
            vec![file("lost.txt", "lost")],
            None,
        )
        .err()
        .unwrap();
    assert_eq!(error.code, LibraryErrorCode::NotFound);
    let error = service
        .add_staged(&actor(), commit(" ", AddTo::NewBook), vec![], None)
        .err()
        .unwrap();
    assert_eq!(error.code, LibraryErrorCode::InvalidArgument);
}

#[test]
fn invalid_identifiers_and_missing_books_have_shared_error_codes() {
    let (_directory, mut library, _) = fixture();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    assert_eq!(
        service.get_book("not-an-id").err().unwrap().code,
        LibraryErrorCode::InvalidArgument
    );
    assert_eq!(
        service.get_book("99999").err().unwrap().code,
        LibraryErrorCode::NotFound
    );
    let mut invalid = query(Some(50));
    invalid.author_ids = vec!["not-an-author".into()];
    assert_eq!(
        service.query_books(invalid).err().unwrap().code,
        LibraryErrorCode::InvalidArgument
    );
}

#[test]
fn warm_all_books_page_zero_stays_fresh_after_writes() {
    use citadel_core::library::BookPageCache;
    let (_directory, mut library, id) = fixture();
    let pages = BookPageCache::new();
    let cached_query = query(Some(50));
    let first = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(&pages, cached_query.clone())
        .unwrap();
    assert_eq!(first.items[0].title, "Contract Book");
    assert_eq!(pages.len(), 1);
    let again = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(&pages, cached_query.clone())
        .unwrap();
    assert_eq!(again.items[0].title, "Contract Book");
    assert_eq!(pages.len(), 1);

    // A write by the same handle changes the token, so the page is rebuilt.
    LibraryService::new(&mut library, &AssetUrlBuilder)
        .update_book(
            &actor(),
            &id,
            serde_json::from_value(serde_json::json!({"title": "Changed Contract"})).unwrap(),
        )
        .unwrap();
    let changed = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(&pages, cached_query.clone())
        .unwrap();
    assert_eq!(changed.items[0].title, "Changed Contract");

    // An edit by another connection (Calibre) also invalidates the page.
    let mut other = Library::open(library.library_path()).unwrap();
    other
        .update_book(
            BookId(id.parse().unwrap()),
            LibraryBookUpdate {
                title: Some("External Contract".into()),
                ..LibraryBookUpdate::default()
            },
        )
        .unwrap();
    drop(other);
    let external = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(&pages, cached_query)
        .unwrap();
    assert_eq!(external.items[0].title, "External Contract");

    // A filtered query is never served from the All Books cache.
    let filtered = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(
            &pages,
            LibraryBookQuery {
                text: Some("no such book".into()),
                ..query(None)
            },
        )
        .unwrap();
    assert_eq!(filtered.total, 0);

    // A different sort and limit is its own cache key.
    let descending = LibraryBookQuery {
        sort: BookSortOrder::TitleDesc,
        limit: Some(1),
        ..LibraryBookQuery::default()
    };
    let page = LibraryService::new(&mut library, &AssetUrlBuilder)
        .query_books_cached(&pages, descending)
        .unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].title, "External Contract");
    assert!(pages.len() >= 1);
}
