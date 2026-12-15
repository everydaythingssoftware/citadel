//! `FilterIndex` and the SQL queries agree on `only_included`: a shelf with
//! no rules keeps only the books added to it by hand.

use std::collections::HashMap;

use citadel_core::{
    contracts::{LibraryBookFilter, LibraryBookQuery},
    filter_values::FilterValueCache,
};
use libcalibre::{BookAdd, BookId, BookQuery, Library};

fn book(title: &str, author: &str) -> BookAdd {
    BookAdd {
        title: title.into(),
        author_names: vec![author.into()],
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

struct Fixture {
    _directory: tempfile::TempDir,
    library: Library,
    cache: FilterValueCache,
    ids: Vec<BookId>,
}

fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path()).unwrap();
    let mut ids = Vec::new();
    for title in ["Dune", "Earthsea", "Hyperion", "Emma", "Deep Work"] {
        ids.push(library.add_book(book(title, "Some Author")).unwrap().id);
    }
    Fixture {
        _directory: directory,
        library,
        cache: FilterValueCache::new(),
        ids,
    }
}

impl Fixture {
    fn sql_ids(&mut self, query: &BookQuery) -> Vec<i32> {
        let mut ids: Vec<i32> = self
            .library
            .query_books(query.clone())
            .unwrap()
            .items
            .iter()
            .map(|book| book.id.as_i32())
            .collect();
        ids.sort_unstable();
        ids
    }

    fn index_ids(&mut self, query: &BookQuery) -> Vec<i32> {
        let index = self.cache.index(&mut self.library).unwrap();
        let matched = index.matching(query).unwrap();
        index
            .book_ids(&matched)
            .iter()
            .map(|id| id.as_i32())
            .collect()
    }

    fn assert_agrees(&mut self, query: BookQuery) -> Vec<i32> {
        let expected = self.sql_ids(&query);
        assert_eq!(self.index_ids(&query), expected, "{query:?}");
        expected
    }
}

#[test]
fn only_included_with_empty_include_matches_nothing_in_sql_and_index() {
    let mut f = fixture();
    let ids = f.assert_agrees(BookQuery {
        only_included: true,
        ..BookQuery::default()
    });
    assert!(ids.is_empty());
}

#[test]
fn only_included_with_three_books_matches_exactly_those_in_sql_and_index() {
    let mut f = fixture();
    let included = vec![f.ids[0], f.ids[2], f.ids[3]];
    let ids = f.assert_agrees(BookQuery {
        only_included: true,
        include_book_ids: included.clone(),
        ..BookQuery::default()
    });
    let mut expected: Vec<i32> = included.iter().map(|id| id.as_i32()).collect();
    expected.sort_unstable();
    assert_eq!(ids, expected);
}

#[test]
fn only_included_honours_exclusions_and_narrowing_in_sql_and_index() {
    let mut f = fixture();
    let included = vec![f.ids[0], f.ids[1], f.ids[3]];
    let ids = f.assert_agrees(BookQuery {
        only_included: true,
        include_book_ids: included.clone(),
        exclude_book_ids: vec![f.ids[1]],
        ..BookQuery::default()
    });
    assert_eq!(ids, vec![f.ids[0].as_i32(), f.ids[3].as_i32()]);

    let narrowed = f.assert_agrees(BookQuery {
        only_included: true,
        include_book_ids: included,
        exclude_book_ids: vec![f.ids[1]],
        narrow: Some(Box::new(BookQuery {
            text: Some("dune".into()),
            ..BookQuery::default()
        })),
        ..BookQuery::default()
    });
    assert_eq!(narrowed, vec![f.ids[0].as_i32()]);

    let searched = f.assert_agrees(BookQuery {
        only_included: true,
        include_book_ids: vec![f.ids[0], f.ids[3]],
        text: Some("em".into()),
        ..BookQuery::default()
    });
    assert_eq!(searched, vec![f.ids[3].as_i32()]);
}

#[test]
fn filter_contract_carries_only_included() {
    let filter = LibraryBookFilter {
        only_included: true,
        ..LibraryBookFilter::default()
    };
    let query = LibraryBookQuery::from(filter);
    assert!(query.only_included);
    assert!(!LibraryBookQuery::default().only_included);
}
