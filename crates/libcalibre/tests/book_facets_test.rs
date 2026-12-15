// Tests for the language, format, sequence and read-state filters of
// Library::query_books, and for Library::query_book_facets.
#[allow(dead_code, unused_imports)]
mod common;

use common::setup_with_library;
use diesel::sql_query;
use diesel::sql_types::{Integer, Text};
use diesel::RunQueryDsl;
use libcalibre::{
    BookAdd, BookFacets, BookId, BookQuery, BookSequence, Library, ReadState, ValueFacet,
};
use std::collections::HashMap;

fn book(title: &str, author_names: &[&str]) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: author_names.iter().map(|n| (*n).to_string()).collect(),
        tags: None,
        series: None,
        series_index: None,
        publisher: None,
        publication_date: None,
        rating: None,
        description: None,
        identifiers: HashMap::new(),
        language: None,
        file_paths: vec![],
    }
}

fn titles(lib: &mut Library, query: BookQuery) -> Vec<String> {
    let page = lib.query_books(query).unwrap();
    assert_eq!(page.total, page.items.len() as u64);
    page.items.into_iter().map(|b| b.title).collect()
}

fn facets(lib: &mut Library, query: BookQuery) -> BookFacets {
    lib.query_book_facets(query).unwrap()
}

fn values(facets: &[ValueFacet]) -> Vec<(&str, u64)> {
    facets
        .iter()
        .map(|f| (f.value.as_str(), f.book_count))
        .collect()
}

/// A `data` row is all the filters look at, so no file is written.
fn add_format(lib: &mut Library, book_id: BookId, format: &str) {
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path())
        .expect("failed to open test db");
    sql_query("INSERT INTO data (book, format, uncompressed_size, name) VALUES (?, ?, 1, 'file')")
        .bind::<Integer, _>(book_id.as_i32())
        .bind::<Text, _>(format)
        .execute(&mut conn)
        .expect("failed to insert data row");
}

fn with_language(title: &str, language: &str) -> BookAdd {
    BookAdd {
        language: Some(language.to_string()),
        ..book(title, &["Someone"])
    }
}

fn in_series(title: &str, series: &str, index: f32) -> BookAdd {
    BookAdd {
        series: Some(series.to_string()),
        series_index: Some(index),
        ..book(title, &["Someone"])
    }
}

// =============================================================================
// Filters
// =============================================================================

#[test]
fn test_language_filter() {
    let (_temp, mut lib) = setup_with_library();
    lib.add_book(with_language("Le Petit Prince", "fra"))
        .unwrap();
    lib.add_book(with_language("Emma", "eng")).unwrap();
    lib.add_book(book("No Language", &[])).unwrap();

    let french = titles(
        &mut lib,
        BookQuery {
            languages: vec!["fra".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(french, ["Le Petit Prince"]);

    let unknown = titles(
        &mut lib,
        BookQuery {
            languages: vec!["deu".to_string()],
            ..BookQuery::default()
        },
    );
    assert!(unknown.is_empty());
}

#[test]
fn test_format_filter_ignores_case() {
    let (_temp, mut lib) = setup_with_library();
    let epub = lib.add_book(book("Has Epub", &[])).unwrap();
    let both = lib.add_book(book("Has Both", &[])).unwrap();
    lib.add_book(book("No Files", &[])).unwrap();
    add_format(&mut lib, epub.id, "EPUB");
    add_format(&mut lib, both.id, "epub");
    add_format(&mut lib, both.id, "PDF");

    let epubs = titles(
        &mut lib,
        BookQuery {
            formats: vec!["EPUB".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(epubs, ["Has Both", "Has Epub"]);

    let pdfs = titles(
        &mut lib,
        BookQuery {
            formats: vec!["pdf".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(pdfs, ["Has Both"]);
}

#[test]
fn test_sequence_filter() {
    let (_temp, mut lib) = setup_with_library();
    lib.add_book(in_series("Prequel", "Saga", 0.0)).unwrap();
    lib.add_book(in_series("Opener", "Other Saga", 1.0))
        .unwrap();
    lib.add_book(in_series("Sequel", "Saga", 2.0)).unwrap();
    lib.add_book(book("Alone", &[])).unwrap();

    let sequence = |lib: &mut Library, sequence| {
        titles(
            lib,
            BookQuery {
                sequence: Some(sequence),
                ..BookQuery::default()
            },
        )
    };
    assert_eq!(sequence(&mut lib, BookSequence::FirstInSeries), ["Opener"]);
    assert_eq!(
        sequence(&mut lib, BookSequence::InSeries),
        ["Opener", "Prequel", "Sequel"]
    );
    assert_eq!(sequence(&mut lib, BookSequence::Standalone), ["Alone"]);
}

#[test]
fn test_read_state_filter() {
    let (_temp, mut lib) = setup_with_library();
    let read = lib.add_book(book("Read", &[])).unwrap();
    let toggled = lib.add_book(book("Toggled Back", &[])).unwrap();
    lib.add_book(book("Untouched", &[])).unwrap();
    lib.set_book_read_state(read.id, true).unwrap();
    lib.set_book_read_state(toggled.id, true).unwrap();
    lib.set_book_read_state(toggled.id, false).unwrap();

    let by_state = |lib: &mut Library, state| {
        titles(
            lib,
            BookQuery {
                read_state: Some(state),
                ..BookQuery::default()
            },
        )
    };
    assert_eq!(by_state(&mut lib, ReadState::Read), ["Read"]);
    assert_eq!(
        by_state(&mut lib, ReadState::Unread),
        ["Toggled Back", "Untouched"]
    );

    // hide_read still means unread.
    let hidden = titles(
        &mut lib,
        BookQuery {
            hide_read: true,
            ..BookQuery::default()
        },
    );
    assert_eq!(hidden, ["Toggled Back", "Untouched"]);
}

#[test]
fn test_read_state_without_read_column() {
    let (_temp, mut lib) = setup_with_library();
    lib.add_book(book("Fresh", &[])).unwrap();

    let read = titles(
        &mut lib,
        BookQuery {
            read_state: Some(ReadState::Read),
            ..BookQuery::default()
        },
    );
    assert!(read.is_empty());

    let unread = titles(
        &mut lib,
        BookQuery {
            read_state: Some(ReadState::Unread),
            ..BookQuery::default()
        },
    );
    assert_eq!(unread, ["Fresh"]);
}

#[test]
fn test_new_filters_compose() {
    let (_temp, mut lib) = setup_with_library();
    let wanted = lib
        .add_book(BookAdd {
            language: Some("fra".to_string()),
            ..in_series("Tome Un", "Saga", 1.0)
        })
        .unwrap();
    let wrong_format = lib
        .add_book(BookAdd {
            language: Some("fra".to_string()),
            ..in_series("Tome Un Bis", "Autre", 1.0)
        })
        .unwrap();
    lib.add_book(with_language("Seul", "fra")).unwrap();
    add_format(&mut lib, wanted.id, "EPUB");
    add_format(&mut lib, wrong_format.id, "PDF");

    let found = titles(
        &mut lib,
        BookQuery {
            languages: vec!["fra".to_string()],
            formats: vec!["epub".to_string()],
            sequence: Some(BookSequence::FirstInSeries),
            read_state: Some(ReadState::Unread),
            ..BookQuery::default()
        },
    );
    assert_eq!(found, ["Tome Un"]);
}

// =============================================================================
// Facets
// =============================================================================

/// Four books:
/// - "Un" (fra, EPUB, Saga #1, read, tags fantasy+classic, by Dumas)
/// - "Deux" (fra, EPUB + PDF, Saga #2, tag fantasy, by Dumas)
/// - "One" (eng, PDF, standalone, tag classic, by Austen)
/// - "Two" (eng, no files, standalone, by Austen and Dumas)
fn facet_fixture(lib: &mut Library) {
    let un = lib
        .add_book(BookAdd {
            language: Some("fra".to_string()),
            tags: Some(vec!["fantasy".to_string(), "classic".to_string()]),
            series: Some("Saga".to_string()),
            series_index: Some(1.0),
            ..book("Un", &["Dumas"])
        })
        .unwrap();
    let deux = lib
        .add_book(BookAdd {
            language: Some("fra".to_string()),
            tags: Some(vec!["fantasy".to_string()]),
            series: Some("Saga".to_string()),
            series_index: Some(2.0),
            ..book("Deux", &["Dumas"])
        })
        .unwrap();
    let one = lib
        .add_book(BookAdd {
            language: Some("eng".to_string()),
            tags: Some(vec!["classic".to_string()]),
            ..book("One", &["Austen"])
        })
        .unwrap();
    lib.add_book(BookAdd {
        language: Some("eng".to_string()),
        ..book("Two", &["Austen", "Dumas"])
    })
    .unwrap();
    add_format(lib, un.id, "EPUB");
    add_format(lib, deux.id, "epub");
    add_format(lib, deux.id, "PDF");
    add_format(lib, one.id, "PDF");
    lib.set_book_read_state(un.id, true).unwrap();
}

#[test]
fn test_facets_count_the_whole_library() {
    let (_temp, mut lib) = setup_with_library();
    facet_fixture(&mut lib);

    let f = facets(&mut lib, BookQuery::default());
    assert_eq!(f.total, 4);
    assert!(f.has_read_column);
    assert_eq!((f.read, f.unread), (1, 3));
    assert_eq!((f.first_in_series, f.in_series, f.standalone), (1, 2, 2));
    assert_eq!(values(&f.languages), [("eng", 2), ("fra", 2)]);
    assert_eq!(values(&f.formats), [("EPUB", 2), ("PDF", 2)]);
    let tags: Vec<(&str, u64)> = f
        .tags
        .iter()
        .map(|t| (t.name.as_str(), t.book_count))
        .collect();
    assert_eq!(tags, [("classic", 2), ("fantasy", 2)]);
    let authors: Vec<(&str, u64)> = f
        .authors
        .iter()
        .map(|a| (a.name.as_str(), a.book_count))
        .collect();
    assert_eq!(authors, [("Dumas", 3), ("Austen", 2)]);
}

#[test]
fn test_facets_count_what_adding_a_value_would_leave() {
    let (_temp, mut lib) = setup_with_library();
    facet_fixture(&mut lib);

    let f = facets(
        &mut lib,
        BookQuery {
            languages: vec!["fra".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 2);
    // Filters combine: no French book is also in English.
    assert_eq!(values(&f.languages), [("fra", 2)]);
    // Other dimensions count only the French books.
    assert_eq!(values(&f.formats), [("EPUB", 2), ("PDF", 1)]);
    assert_eq!((f.read, f.unread), (1, 1));
    assert_eq!((f.first_in_series, f.in_series, f.standalone), (1, 2, 0));
    assert_eq!(f.authors.len(), 1);
    assert_eq!(f.authors[0].name, "Dumas");
    assert_eq!(f.authors[0].book_count, 2);

    let f = facets(
        &mut lib,
        BookQuery {
            formats: vec!["pdf".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 2);
    assert_eq!(values(&f.formats), [("PDF", 2), ("EPUB", 1)]);
    assert_eq!(values(&f.languages), [("eng", 1), ("fra", 1)]);

    let f = facets(
        &mut lib,
        BookQuery {
            sequence: Some(BookSequence::Standalone),
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 2);
    assert_eq!((f.first_in_series, f.in_series, f.standalone), (1, 2, 2));
    assert_eq!(values(&f.languages), [("eng", 2)]);

    let f = facets(
        &mut lib,
        BookQuery {
            read_state: Some(ReadState::Read),
            hide_read: true,
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 0);
    assert_eq!((f.read, f.unread), (1, 3));
    assert!(f.languages.is_empty());

    let dumas = lib
        .authors()
        .unwrap()
        .into_iter()
        .find(|a| a.name == "Dumas")
        .unwrap();
    let f = facets(
        &mut lib,
        BookQuery {
            author_ids: vec![dumas.id],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 3);
    assert_eq!(f.authors.len(), 2);
    assert_eq!(values(&f.languages), [("fra", 2), ("eng", 1)]);

    let classic = f.tags.iter().find(|t| t.name == "classic").unwrap().id;
    let f = facets(
        &mut lib,
        BookQuery {
            tag_ids: vec![classic],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 2);
    let tags: Vec<(&str, u64)> = f
        .tags
        .iter()
        .map(|t| (t.name.as_str(), t.book_count))
        .collect();
    assert_eq!(tags, [("classic", 2), ("fantasy", 1)]);
    assert_eq!(values(&f.languages), [("eng", 1), ("fra", 1)]);
}

#[test]
fn test_facets_apply_text_filter() {
    let (_temp, mut lib) = setup_with_library();
    facet_fixture(&mut lib);

    let f = facets(
        &mut lib,
        BookQuery {
            text: Some("austen".to_string()),
            languages: vec!["eng".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 2);
    assert_eq!(values(&f.languages), [("eng", 2)]);
    assert_eq!(values(&f.formats), [("PDF", 1)]);
}

#[test]
fn test_facets_without_read_column() {
    let temp = tempfile::tempdir().unwrap();
    let mut lib = Library::create_library_at(temp.path().to_str().unwrap())
        .unwrap()
        .without_read_column();
    lib.add_book(book("A", &[])).unwrap();
    lib.add_book(book("B", &[])).unwrap();

    let f = facets(&mut lib, BookQuery::default());
    assert!(!f.has_read_column);
    assert_eq!((f.read, f.unread), (0, 2));

    let f = facets(
        &mut lib,
        BookQuery {
            read_state: Some(ReadState::Read),
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 0);
    assert_eq!((f.read, f.unread), (0, 2));
}

#[test]
fn test_facets_list_top_eight_tags_and_authors() {
    let (_temp, mut lib) = setup_with_library();
    for n in 0..10 {
        let tags = (n..10).map(|t| format!("tag {t}")).collect();
        lib.add_book(BookAdd {
            tags: Some(tags),
            ..book(&format!("Book {n}"), &[&format!("Author {n}")])
        })
        .unwrap();
    }

    let f = facets(&mut lib, BookQuery::default());
    let tags: Vec<&str> = f.tags.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(
        tags,
        ["tag 9", "tag 8", "tag 7", "tag 6", "tag 5", "tag 4", "tag 3", "tag 2"]
    );
    // Ties are broken by name.
    let authors: Vec<&str> = f.authors.iter().map(|a| a.name.as_str()).collect();
    assert_eq!(
        authors,
        [
            "Author 0", "Author 1", "Author 2", "Author 3", "Author 4", "Author 5", "Author 6",
            "Author 7"
        ]
    );
}

#[test]
fn test_start_of_a_series_is_book_one_not_a_prequel() {
    let (_temp, mut lib) = setup_with_library();
    for (title, index) in [
        ("Prequel", 0.5),
        ("Origins", 0.1),
        ("Leviathan", 1.0),
        ("Gate", 2.0),
    ] {
        lib.add_book(BookAdd {
            series: Some("Expanse".to_string()),
            series_index: Some(index),
            ..book(title, &["Corey"])
        })
        .unwrap();
    }

    let f = facets(&mut lib, BookQuery::default());
    assert_eq!((f.first_in_series, f.in_series), (1, 4));
    let f = facets(
        &mut lib,
        BookQuery {
            sequence: Some(BookSequence::FirstInSeries),
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 1);
}

#[test]
fn test_every_value_of_a_filter_must_match() {
    let (_temp, mut lib) = setup_with_library();
    facet_fixture(&mut lib);
    let tags = facets(&mut lib, BookQuery::default()).tags;
    let id = |name: &str| tags.iter().find(|t| t.name == name).unwrap().id;

    let both = BookQuery {
        tag_ids: vec![id("fantasy"), id("classic")],
        ..BookQuery::default()
    };
    assert_eq!(titles(&mut lib, both.clone()), ["Un"]);
    assert_eq!(facets(&mut lib, both).total, 1);

    let f = facets(
        &mut lib,
        BookQuery {
            formats: vec!["epub".to_string(), "PDF".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(f.total, 1);
    assert_eq!(values(&f.languages), [("fra", 1)]);
}
