// Tests for BookQuery::only_included: a shelf holding only its included books.
#[allow(dead_code, unused_imports)]
mod common;

use common::setup_with_library;
use libcalibre::{BookAdd, BookId, BookQuery, Library};
use std::collections::HashMap;

fn book(title: &str, author_names: &[&str], tags: &[&str]) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: author_names
            .iter()
            .map(|name| (*name).to_string())
            .collect(),
        tags: Some(tags.iter().map(|tag| (*tag).to_string()).collect()),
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
    let page = lib.query_books(query.clone()).unwrap();
    assert_eq!(page.total, page.items.len() as u64);
    let facets = lib.query_book_facets(query).unwrap();
    assert_eq!(facets.total, page.total);
    page.items.into_iter().map(|book| book.title).collect()
}

fn id(lib: &mut Library, title: &str) -> BookId {
    lib.query_books(BookQuery {
        text: Some(title.to_string()),
        ..BookQuery::default()
    })
    .unwrap()
    .items
    .into_iter()
    .find(|book| book.title == title)
    .expect("book not found")
    .id
}

/// Five books:
/// - Dune (Frank Herbert; sf)
/// - Earthsea (Ursula K. Le Guin; fantasy)
/// - Hyperion (Dan Simmons; sf)
/// - Emma (Jane Austen; romance)
/// - Deep Work (Cal Newport; productivity)
fn fixture(lib: &mut Library) {
    lib.add_book(book("Dune", &["Frank Herbert"], &["sf"]))
        .unwrap();
    lib.add_book(book("Earthsea", &["Ursula K. Le Guin"], &["fantasy"]))
        .unwrap();
    lib.add_book(book("Hyperion", &["Dan Simmons"], &["sf"]))
        .unwrap();
    lib.add_book(book("Emma", &["Jane Austen"], &["romance"]))
        .unwrap();
    lib.add_book(book("Deep Work", &["Cal Newport"], &["productivity"]))
        .unwrap();
}

#[test]
fn only_included_with_no_books_included_matches_nothing() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);

    let shown = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            ..BookQuery::default()
        },
    );
    assert!(shown.is_empty());
}

#[test]
fn only_included_matches_exactly_the_included_books() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let earthsea = id(&mut lib, "Earthsea");
    let emma = id(&mut lib, "Emma");
    let deep = id(&mut lib, "Deep Work");

    let shown = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            include_book_ids: vec![earthsea, emma, deep],
            ..BookQuery::default()
        },
    );
    assert_eq!(shown, ["Deep Work", "Earthsea", "Emma"]);
}

#[test]
fn only_included_still_applies_exclusions_narrowing_and_text() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let dune = id(&mut lib, "Dune");
    let earthsea = id(&mut lib, "Earthsea");
    let emma = id(&mut lib, "Emma");
    let included = vec![dune, earthsea, emma];

    let excluded = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            include_book_ids: included.clone(),
            exclude_book_ids: vec![earthsea],
            ..BookQuery::default()
        },
    );
    assert_eq!(excluded, ["Dune", "Emma"]);

    let narrowed = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            include_book_ids: included.clone(),
            exclude_book_ids: vec![earthsea],
            narrow: Some(Box::new(BookQuery {
                text: Some("dune".to_string()),
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        },
    );
    assert_eq!(narrowed, ["Dune"]);

    let searched = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            include_book_ids: included,
            text: Some("em".to_string()),
            ..BookQuery::default()
        },
    );
    assert_eq!(searched, ["Emma"]);
}

#[test]
fn only_included_without_include_ignores_unfiltered_books_and_keeps_exclusions() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let dune = id(&mut lib, "Dune");

    // With only_included set, an empty include list matches nothing; it does
    // not fall back to the unfiltered library as the usual include does.
    let shown = titles(
        &mut lib,
        BookQuery {
            only_included: true,
            exclude_book_ids: vec![dune],
            ..BookQuery::default()
        },
    );
    assert!(shown.is_empty());

    let usual = titles(
        &mut lib,
        BookQuery {
            exclude_book_ids: vec![dune],
            ..BookQuery::default()
        },
    );
    assert_eq!(usual, ["Deep Work", "Earthsea", "Emma", "Hyperion"]);
}
