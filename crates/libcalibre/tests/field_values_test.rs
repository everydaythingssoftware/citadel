// Tests for Library::query_field_values, Library::book_links and
// Library::change_token.
#[allow(dead_code, unused_imports)]
mod common;

use common::setup_with_library;
use diesel::sql_query;
use diesel::sql_types::{Integer, Text};
use diesel::RunQueryDsl;
use libcalibre::{BookAdd, BookId, BookListField, BookQuery, BookUpdate, FieldValueId, Library};
use std::collections::HashMap;

fn book(title: &str, authors: &[&str], tags: &[&str], publisher: Option<&str>) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: authors.iter().map(|name| (*name).to_string()).collect(),
        tags: Some(tags.iter().map(|tag| (*tag).to_string()).collect()),
        series: None,
        series_index: None,
        publisher: publisher.map(str::to_string),
        publication_date: None,
        rating: None,
        description: None,
        identifiers: HashMap::new(),
        language: Some("eng".to_string()),
        file_paths: vec![],
    }
}

fn add_format(lib: &mut Library, book_id: BookId, format: &str) {
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path()).unwrap();
    sql_query("INSERT INTO data (book, format, uncompressed_size, name) VALUES (?, ?, 1, 'file')")
        .bind::<Integer, _>(book_id.as_i32())
        .bind::<Text, _>(format)
        .execute(&mut conn)
        .unwrap();
}

fn names(
    lib: &mut Library,
    query: &BookQuery,
    field: BookListField,
    search: Option<&str>,
    limit: Option<usize>,
) -> Vec<String> {
    lib.query_field_values(query, field, search, limit)
        .unwrap()
        .into_iter()
        .map(|value| value.name)
        .collect()
}

/// - Dune (Frank Herbert; sf, classic; Chilton; EPUB)
/// - Children of Dune (Frank Herbert; sf; epub)
/// - Emma (Jane Austen; romance, classic; PDF)
fn fixture() -> (tempfile::TempDir, Library, BookId) {
    let (dir, mut lib) = setup_with_library();
    let dune = lib
        .add_book(book(
            "Dune",
            &["Frank Herbert"],
            &["sf", "classic"],
            Some("Chilton"),
        ))
        .unwrap()
        .id;
    add_format(&mut lib, dune, "EPUB");
    let children = lib
        .add_book(book("Children of Dune", &["Frank Herbert"], &["sf"], None))
        .unwrap()
        .id;
    add_format(&mut lib, children, "epub");
    let emma = lib
        .add_book(book(
            "Emma",
            &["Jane Austen"],
            &["romance", "classic"],
            None,
        ))
        .unwrap()
        .id;
    add_format(&mut lib, emma, "PDF");
    (dir, lib, dune)
}

#[test]
fn values_come_from_the_matching_books_only() {
    let (_dir, mut lib, _) = fixture();
    let dune = BookQuery {
        text: Some("dune".into()),
        ..BookQuery::default()
    };
    assert_eq!(
        names(&mut lib, &dune, BookListField::Authors, None, None),
        ["Frank Herbert"]
    );
    assert_eq!(
        names(&mut lib, &dune, BookListField::Tags, None, None),
        ["classic", "sf"]
    );
    assert_eq!(
        names(&mut lib, &dune, BookListField::Publishers, None, None),
        ["Chilton"]
    );
    // Formats are upper-cased and listed once.
    assert_eq!(
        names(&mut lib, &dune, BookListField::Formats, None, None),
        ["EPUB"]
    );
    assert_eq!(
        names(
            &mut lib,
            &BookQuery::default(),
            BookListField::Formats,
            None,
            None
        ),
        ["EPUB", "PDF"]
    );
    let languages = lib
        .query_field_values(&dune, BookListField::Languages, None, None)
        .unwrap();
    assert_eq!(languages[0].id, FieldValueId::Code("eng".into()));
}

#[test]
fn authors_sort_by_sort_name_and_a_search_ranks_starts_first() {
    let (_dir, mut lib, _) = fixture();
    let all = BookQuery::default();
    assert_eq!(
        names(&mut lib, &all, BookListField::Authors, None, None),
        ["Jane Austen", "Frank Herbert"]
    );
    assert_eq!(
        names(&mut lib, &all, BookListField::Tags, Some("C"), None),
        ["classic", "romance"]
    );
    assert_eq!(
        names(&mut lib, &all, BookListField::Authors, Some("a"), None),
        ["Jane Austen", "Frank Herbert"]
    );
    assert_eq!(
        names(&mut lib, &all, BookListField::Authors, Some("her"), None),
        ["Frank Herbert"]
    );
    assert_eq!(
        names(&mut lib, &all, BookListField::Tags, None, Some(1)),
        ["classic"]
    );
    // LIKE wildcards in a search are plain text.
    assert!(names(&mut lib, &all, BookListField::Tags, Some("%"), None).is_empty());
}

#[test]
fn book_links_hold_every_book_and_link() {
    let (_dir, mut lib, dune) = fixture();
    lib.set_book_read_state(dune, true).unwrap();
    let links = lib.book_links().unwrap();
    assert_eq!(links.books.len(), 3);
    assert!(links.has_read_column);
    assert!(links.books[0].is_read);
    assert!(!links.books[1].is_read);
    assert_eq!(links.tags.values.len(), 3);
    assert_eq!(links.tags.links.len(), 5);
    assert_eq!(links.formats.links.len(), 3);
    assert_eq!(links.field(BookListField::Authors).values.len(), 2);
}

#[test]
fn the_change_token_moves_on_every_write_only() {
    let (_dir, mut lib, dune) = fixture();
    let before = lib.change_token().unwrap();
    lib.query_books(BookQuery::default()).unwrap();
    lib.book_links().unwrap();
    assert_eq!(lib.change_token().unwrap(), before);

    lib.update_book(
        dune,
        BookUpdate {
            tags: Some(vec!["sf".into()]),
            ..BookUpdate::default()
        },
    )
    .unwrap();
    let after_edit = lib.change_token().unwrap();
    assert_ne!(after_edit, before);

    let mut other = Library::open(lib.library_path()).unwrap();
    assert_ne!(other.change_token().unwrap(), after_edit);
    other
        .add_book(book("Persuasion", &["Jane Austen"], &[], None))
        .unwrap();
    assert_ne!(lib.change_token().unwrap(), after_edit);
}

fn ids(lib: &mut Library, query: BookQuery) -> Vec<i32> {
    let mut ids: Vec<i32> = lib
        .query_books(query)
        .unwrap()
        .items
        .iter()
        .map(|book| book.id.as_i32())
        .collect();
    ids.sort_unstable();
    ids
}

#[test]
fn the_journal_lists_what_this_handles_writes_touched() {
    let (_dir, mut lib, dune) = fixture();
    let untracked = lib.change_token().unwrap();
    lib.update_book(
        dune,
        BookUpdate {
            title: Some("Dune!".into()),
            ..BookUpdate::default()
        },
    )
    .unwrap();
    assert!(lib.track_changes().unwrap());
    // A write before the journal started can't be described.
    assert_eq!(lib.changes_since(&untracked).unwrap(), None);

    let start = lib.change_token().unwrap();
    let nothing = lib.changes_since(&start).unwrap().unwrap();
    assert!(nothing.books.is_empty() && nothing.values.is_empty());
    assert_eq!(nothing.token, start);

    lib.update_book(
        dune,
        BookUpdate {
            tags: Some(vec!["sf".into(), "desert".into()]),
            ..BookUpdate::default()
        },
    )
    .unwrap();
    let emma = BookId(3);
    lib.set_book_read_state(emma, true).unwrap();
    // The read column was created: a schema change, beyond the journal.
    assert_eq!(lib.changes_since(&start).unwrap(), None);

    assert!(lib.track_changes().unwrap());
    let tracked = lib.change_token().unwrap();
    lib.update_book(
        dune,
        BookUpdate {
            tags: Some(vec!["sf".into(), "spice".into()]),
            ..BookUpdate::default()
        },
    )
    .unwrap();
    lib.set_book_read_state(emma, false).unwrap();
    let changes = lib.changes_since(&tracked).unwrap().unwrap();
    assert_eq!(changes.books, [dune, emma]);
    // "spice" was added and the unused "desert" removed.
    let tags: Vec<i32> = changes
        .values
        .iter()
        .filter(|(field, _)| *field == BookListField::Tags)
        .map(|(_, id)| *id)
        .collect();
    assert_eq!(tags.len(), 2);
    assert_eq!(changes.token, lib.change_token().unwrap());
    // Reading the journal takes nothing from it.
    assert_eq!(lib.changes_since(&tracked).unwrap().unwrap(), changes);
    // Later tokens see only later changes.
    assert!(lib
        .changes_since(&changes.token)
        .unwrap()
        .unwrap()
        .books
        .is_empty());

    // Another connection's commit can't be described.
    let mut other = Library::open(lib.library_path()).unwrap();
    other
        .add_book(book("Persuasion", &["Jane Austen"], &[], None))
        .unwrap();
    assert_eq!(lib.changes_since(&changes.token).unwrap(), None);
    // Nor can another handle's token.
    let theirs = other.change_token().unwrap();
    assert_eq!(lib.changes_since(&theirs).unwrap(), None);
}

#[test]
fn a_read_only_handle_keeps_no_journal() {
    let (dir, lib, _) = fixture();
    drop(lib);
    let mut lib = Library::open_read_only(dir.path()).unwrap();
    assert!(!lib.track_changes().unwrap());
    let token = lib.change_token().unwrap();
    assert_eq!(lib.changes_since(&token).unwrap(), None);
}

#[test]
fn book_links_for_some_books_match_the_whole_read() {
    let (_dir, mut lib, dune) = fixture();
    lib.set_book_read_state(dune, true).unwrap();
    let whole = lib.book_links().unwrap();
    let some = lib.book_links_for(&[dune, BookId(99)]).unwrap();
    assert_eq!(some.books.len(), 1);
    assert_eq!(some.books[0].id, dune);
    assert!(some.books[0].is_read);
    for field in [
        BookListField::Authors,
        BookListField::Tags,
        BookListField::Publishers,
        BookListField::Languages,
        BookListField::Formats,
    ] {
        let named = |links: &libcalibre::FieldLinks| -> Vec<String> {
            links
                .links
                .iter()
                .filter(|(book, _)| *book == dune)
                .map(|(_, at)| links.values[*at as usize].name.clone())
                .collect::<std::collections::BTreeSet<_>>()
                .into_iter()
                .collect()
        };
        assert_eq!(
            named(some.field(field)),
            named(whole.field(field)),
            "{field:?}"
        );
    }
}

#[test]
fn value_lists_and_keys_follow_the_query_order() {
    let (_dir, mut lib, _) = fixture();
    lib.add_book(book(
        "Ёлка",
        &["émile zola", "Émilie"],
        &["Éclair", "eclair2", "Zed", "zed2"],
        None,
    ))
    .unwrap();
    for field in [
        BookListField::Authors,
        BookListField::Series,
        BookListField::Tags,
        BookListField::Publishers,
        BookListField::Languages,
        BookListField::Formats,
    ] {
        let sql = lib
            .query_field_values(&BookQuery::default(), field, None, None)
            .unwrap();
        let listed = lib.field_value_list(field).unwrap();
        // The list also has values no book links to; the order is the same.
        let linked: Vec<_> = listed
            .iter()
            .filter(|value| sql.contains(value))
            .cloned()
            .collect();
        assert_eq!(linked, sql, "{field:?}");
        let keys: Vec<_> = listed.iter().map(|value| value.order_key(field)).collect();
        assert!(keys.windows(2).all(|pair| pair[0] < pair[1]), "{field:?}");
        assert_eq!(
            lib.book_links().unwrap().field(field).values,
            listed,
            "{field:?}"
        );
    }
    let tags = lib.field_value_list(BookListField::Tags).unwrap();
    let ids: Vec<i32> = tags
        .iter()
        .map(|tag| match tag.id {
            FieldValueId::Id(id) => id,
            FieldValueId::Code(_) => unreachable!(),
        })
        .collect();
    let by_id = lib
        .field_values_by_id(BookListField::Tags, &[ids[2], ids[0], 9999])
        .unwrap();
    assert_eq!(by_id, [tags[0].clone(), tags[2].clone()]);
}

/// - Dune: series Dune, publisher Chilton, EPUB
/// - Children of Dune: series Dune, EPUB
/// - Emma: no series, no publisher, PDF, no language
/// - Notes: no series, no tags, no file
fn empty_fixture() -> (tempfile::TempDir, Library, [BookId; 4]) {
    let (dir, mut lib, dune) = fixture();
    let series = |name: &str| BookUpdate {
        series: Some(name.into()),
        ..BookUpdate::default()
    };
    lib.update_book(dune, series("Dune")).unwrap();
    lib.update_book(BookId(2), series("Dune")).unwrap();
    lib.update_book(
        BookId(3),
        BookUpdate {
            language_codes: Some(vec![]),
            ..BookUpdate::default()
        },
    )
    .unwrap();
    let notes = lib
        .add_book(book("Notes", &["Jane Austen"], &[], None))
        .unwrap()
        .id;
    (dir, lib, [dune, BookId(2), BookId(3), notes])
}

#[test]
fn an_empty_field_is_a_filter_value() {
    let (_dir, mut lib, [dune, children, emma, notes]) = empty_fixture();
    let all = |fields: Vec<BookListField>| BookQuery {
        empty_fields: fields,
        ..BookQuery::default()
    };
    assert_eq!(
        ids(&mut lib, all(vec![BookListField::Series])),
        [emma.as_i32(), notes.as_i32()]
    );
    assert_eq!(
        ids(&mut lib, all(vec![BookListField::Tags])),
        [notes.as_i32()]
    );
    assert_eq!(
        ids(&mut lib, all(vec![BookListField::Formats])),
        [notes.as_i32()]
    );
    assert_eq!(
        ids(&mut lib, all(vec![BookListField::Languages])),
        [emma.as_i32()]
    );
    assert_eq!(
        ids(&mut lib, all(vec![BookListField::Publishers])),
        [children.as_i32(), emma.as_i32(), notes.as_i32()]
    );
    assert!(ids(&mut lib, all(vec![BookListField::Authors])).is_empty());
    // Two empty fields: both.
    assert_eq!(
        ids(
            &mut lib,
            all(vec![BookListField::Series, BookListField::Tags])
        ),
        [notes.as_i32()]
    );

    let series_id = lib.list_series().unwrap()[0].id;
    // Any of: no series, or Dune.
    let either = BookQuery {
        series_ids: vec![series_id],
        empty_fields: vec![BookListField::Series],
        match_any: vec![BookListField::Series],
        ..BookQuery::default()
    };
    assert_eq!(ids(&mut lib, either.clone()).len(), 4);
    // All of: no series and Dune can't both hold.
    let both = BookQuery {
        match_any: vec![],
        ..either
    };
    assert!(ids(&mut lib, both).is_empty());

    // Left out: books with no series go.
    let some = BookQuery {
        excluded_empty_fields: vec![BookListField::Series],
        ..BookQuery::default()
    };
    assert_eq!(
        ids(&mut lib, some.clone()),
        [dune.as_i32(), children.as_i32()]
    );

    // Counts, facets and values honour it.
    let page = lib
        .query_books(BookQuery {
            limit: Some(0),
            ..all(vec![BookListField::Series])
        })
        .unwrap();
    assert_eq!(page.total, 2);
    let facets = lib
        .query_book_facets(all(vec![BookListField::Series]))
        .unwrap();
    assert_eq!(facets.total, 2);
    assert_eq!(facets.in_series, 0);
    assert_eq!(
        names(
            &mut lib,
            &all(vec![BookListField::Series]),
            BookListField::Formats,
            None,
            None
        ),
        ["PDF"]
    );
    assert_eq!(
        names(&mut lib, &some, BookListField::Authors, None, None),
        ["Frank Herbert"]
    );
}
