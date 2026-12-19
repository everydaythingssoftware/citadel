use std::{cell::RefCell, collections::HashMap};

use citadel_core::{
    contracts::{
        BookListField, FilterCondition, FilterExpression, FilterItem, FilterMatch, FilterValueId,
        LibraryBookFilter, LibraryBookQuery, ListOperator,
    },
    filter_values::FilterValueCache,
    library::LibraryService,
    AssetUrlBuilder,
};
use libcalibre::{BookAdd, Library};

struct Fixture {
    _directory: tempfile::TempDir,
    library: RefCell<Library>,
    ids: HashMap<&'static str, String>,
    tags: HashMap<String, i32>,
}

fn book(title: &str, tags: &[&str]) -> BookAdd {
    BookAdd {
        title: title.into(),
        author_names: vec!["Author".into()],
        tags: Some(tags.iter().map(|tag| tag.to_string()).collect()),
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

fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path()).unwrap();
    let mut ids = HashMap::new();
    for (key, title, tags) in [
        ("source", "Dune", &["scifi"][..]),
        ("manual", "Emma", &["classic"][..]),
        ("excluded", "Hyperion", &["scifi"][..]),
        ("rule", "Earthsea", &["fantasy"][..]),
        ("other", "Deep Work", &["nonfiction"][..]),
    ] {
        let id = library.add_book(book(title, tags)).unwrap().id;
        ids.insert(key, id.as_i32().to_string());
    }
    let tags = library
        .list_tags()
        .unwrap()
        .into_iter()
        .map(|tag| (tag.name, tag.id))
        .collect();
    Fixture {
        _directory: directory,
        library: RefCell::new(library),
        ids,
        tags,
    }
}

fn query(f: &Fixture, query: LibraryBookQuery) -> Vec<String> {
    let mut library = f.library.borrow_mut();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let page = service.query_books(query).unwrap();
    let mut ids: Vec<String> = page.items.iter().map(|book| book.id.clone()).collect();
    ids.sort();
    ids
}

fn ids(f: &Fixture, keys: &[&str]) -> Vec<String> {
    let mut values: Vec<String> = keys.iter().map(|key| f.ids[key].clone()).collect();
    values.sort();
    values
}

#[test]
fn source_ids_union_include_and_subtract_exclude() {
    let f = fixture();
    let got = query(
        &f,
        LibraryBookQuery {
            only_included: true,
            include_book_ids: vec![f.ids["manual"].clone()],
            source_book_ids: vec![f.ids["source"].clone(), f.ids["excluded"].clone()],
            exclude_book_ids: vec![f.ids["excluded"].clone()],
            ..LibraryBookQuery::default()
        },
    );
    assert_eq!(got, ids(&f, &["manual", "source"]));
}

#[test]
fn source_only_manual_shelf_shows_source_books() {
    let f = fixture();
    let got = query(
        &f,
        LibraryBookQuery {
            only_included: true,
            source_book_ids: vec![f.ids["source"].clone()],
            ..LibraryBookQuery::default()
        },
    );
    assert_eq!(got, ids(&f, &["source"]));
}

#[test]
fn view_filters_narrow_source_and_manual_books() {
    let f = fixture();
    let narrowed = query(
        &f,
        LibraryBookQuery {
            only_included: true,
            include_book_ids: vec![f.ids["manual"].clone()],
            source_book_ids: vec![f.ids["source"].clone()],
            narrow: Some(LibraryBookFilter {
                text: Some("Dune".into()),
                ..LibraryBookFilter::default()
            }),
            ..LibraryBookQuery::default()
        },
    );
    assert_eq!(narrowed, ids(&f, &["source"]));
}

#[test]
fn rules_and_sources_union_then_exclude_subtracts() {
    let f = fixture();
    let rules = FilterExpression {
        match_: FilterMatch::All,
        items: vec![FilterItem::Condition(FilterCondition::List {
            list: BookListField::Tags,
            operator: ListOperator::AnyOf,
            values: vec![FilterValueId::Number(f.tags["fantasy"])],
            none: false,
        })],
    };
    let united = query(
        &f,
        LibraryBookQuery {
            rules: Some(rules.clone()),
            source_book_ids: vec![f.ids["source"].clone()],
            ..LibraryBookQuery::default()
        },
    );
    assert_eq!(united, ids(&f, &["rule", "source"]));

    let excluded = query(
        &f,
        LibraryBookQuery {
            rules: Some(rules),
            source_book_ids: vec![f.ids["source"].clone(), f.ids["excluded"].clone()],
            exclude_book_ids: vec![f.ids["excluded"].clone()],
            ..LibraryBookQuery::default()
        },
    );
    assert_eq!(excluded, ids(&f, &["rule", "source"]));
}

#[test]
fn source_ids_join_for_facets_and_filter_index_too() {
    let f = fixture();
    let query = LibraryBookQuery {
        only_included: true,
        source_book_ids: vec![f.ids["source"].clone()],
        ..LibraryBookQuery::default()
    };
    let cache = FilterValueCache::new();
    let mut library = f.library.borrow_mut();
    let mut service = LibraryService::new(&mut library, &AssetUrlBuilder);
    let facets = service.query_book_facets(&cache, query.clone()).unwrap();
    assert_eq!(facets.total, 1);
    let page = service
        .list_filter_values(
            &cache,
            citadel_core::contracts::FilterValuesQuery {
                query,
                field: BookListField::Tags,
                search: None,
                limit: Some(10),
                at: None,
            },
        )
        .unwrap();
    assert_eq!(
        page.values
            .iter()
            .map(|value| value.name.as_str())
            .collect::<Vec<_>>(),
        ["scifi"]
    );
}
