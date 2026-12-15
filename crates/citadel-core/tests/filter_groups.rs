//! Filter group contracts: conversion to libcalibre, validation errors and
//! serde round trips.

use std::collections::HashMap;

use citadel_core::{
    contracts::{
        BookListField, BookSequence, FilterCondition, FilterExpression, FilterGroup, FilterItem,
        FilterMatch, FilterPath, FilterValueId, FilterValuesQuery, LibraryBookFilter,
        LibraryBookQuery, ListOperator, ReadState,
    },
    error::{LibraryError, LibraryErrorCode},
    library::LibraryService,
    AssetUrlBuilder,
};
use libcalibre::{BookAdd, Library};

fn fixture() -> (tempfile::TempDir, Library) {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path().to_str().unwrap()).unwrap();
    let add =
        |library: &mut Library, title: &str, tags: &[&str], series: Option<&str>, lang: &str| {
            library
                .add_book(BookAdd {
                    title: title.into(),
                    author_names: vec!["Someone".into()],
                    tags: Some(tags.iter().map(|tag| (*tag).into()).collect()),
                    series: series.map(Into::into),
                    series_index: series.map(|_| 1.0),
                    publisher: None,
                    publication_date: None,
                    rating: None,
                    description: None,
                    identifiers: HashMap::new(),
                    language: Some(lang.into()),
                    file_paths: vec![],
                })
                .unwrap()
                .id
        };
    let _alpha = add(
        &mut library,
        "Alpha",
        &["sf", "classic"],
        Some("Saga"),
        "eng",
    );
    add(&mut library, "Beta", &["fantasy"], None, "fra");
    let gamma = add(&mut library, "Gamma", &["sf"], None, "eng");
    add(&mut library, "Untagged", &[], None, "eng");
    library.set_book_read_state(gamma, true).unwrap();
    (directory, library)
}

fn titles(library: &mut Library, query: LibraryBookQuery) -> Result<Vec<String>, LibraryError> {
    let page = LibraryService::new(library, &AssetUrlBuilder).query_books(query)?;
    Ok(page.items.into_iter().map(|book| book.title).collect())
}

fn tag(library: &mut Library, name: &str) -> i32 {
    library
        .list_tags()
        .unwrap()
        .into_iter()
        .find(|tag| tag.name == name)
        .unwrap()
        .id
}

fn list(
    field: BookListField,
    operator: ListOperator,
    values: Vec<FilterValueId>,
    none: bool,
) -> FilterItem {
    FilterItem::Condition(FilterCondition::List {
        list: field,
        operator,
        values,
        none,
    })
}

fn expr(match_: FilterMatch, items: Vec<FilterItem>) -> Option<FilterExpression> {
    Some(FilterExpression { match_, items })
}

fn query(items: Vec<FilterItem>) -> LibraryBookQuery {
    LibraryBookQuery {
        rules: expr(FilterMatch::All, items),
        ..LibraryBookQuery::default()
    }
}

#[test]
fn dto_conditions_and_groups_convert_to_libcalibre_rules() {
    let (_directory, mut library) = fixture();
    let sf = tag(&mut library, "sf");
    let classic = tag(&mut library, "classic");
    let fantasy = tag(&mut library, "fantasy");

    // Any of two tag conditions.
    let any = LibraryBookQuery {
        rules: expr(
            FilterMatch::Any,
            vec![
                list(
                    BookListField::Tags,
                    ListOperator::AnyOf,
                    vec![FilterValueId::Number(sf)],
                    false,
                ),
                list(
                    BookListField::Tags,
                    ListOperator::AnyOf,
                    vec![FilterValueId::Number(fantasy)],
                    false,
                ),
            ],
        ),
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        titles(&mut library, any).unwrap(),
        ["Alpha", "Beta", "Gamma"]
    );

    // All of tags.
    let all = query(vec![list(
        BookListField::Tags,
        ListOperator::AllOf,
        vec![FilterValueId::Number(sf), FilterValueId::Number(classic)],
        false,
    )]);
    assert_eq!(titles(&mut library, all).unwrap(), ["Alpha"]);

    // None of tags leaves out books with them.
    let none_of = query(vec![list(
        BookListField::Tags,
        ListOperator::NoneOf,
        vec![FilterValueId::Number(sf)],
        false,
    )]);
    assert_eq!(titles(&mut library, none_of).unwrap(), ["Beta", "Untagged"]);

    // None alone: no tags.
    let none = query(vec![list(
        BookListField::Tags,
        ListOperator::AllOf,
        vec![],
        true,
    )]);
    assert_eq!(titles(&mut library, none).unwrap(), ["Untagged"]);

    // None with any of: no tags or sf.
    let none_or = query(vec![list(
        BookListField::Tags,
        ListOperator::AnyOf,
        vec![FilterValueId::Number(sf)],
        true,
    )]);
    assert_eq!(
        titles(&mut library, none_or).unwrap(),
        ["Alpha", "Gamma", "Untagged"]
    );

    // A group inside an all.
    let grouped = query(vec![
        FilterItem::Group(FilterGroup {
            match_: FilterMatch::Any,
            items: vec![
                list(
                    BookListField::Tags,
                    ListOperator::AnyOf,
                    vec![FilterValueId::Number(fantasy)],
                    false,
                ),
                FilterItem::Condition(FilterCondition::ReadState {
                    state: ReadState::Read,
                }),
            ],
        }),
        list(
            BookListField::Languages,
            ListOperator::AllOf,
            vec![FilterValueId::Text("eng".into())],
            false,
        ),
    ]);
    assert_eq!(titles(&mut library, grouped).unwrap(), ["Gamma"]);

    // Read state and place in series as conditions.
    let read = query(vec![FilterItem::Condition(FilterCondition::ReadState {
        state: ReadState::Read,
    })]);
    assert_eq!(titles(&mut library, read).unwrap(), ["Gamma"]);
    let in_series = query(vec![FilterItem::Condition(FilterCondition::Sequence {
        sequence: BookSequence::InSeries,
    })]);
    assert_eq!(titles(&mut library, in_series).unwrap(), ["Alpha"]);

    // Rules on a narrowing filter convert too.
    let narrowed = LibraryBookQuery {
        narrow: Some(LibraryBookFilter {
            rules: expr(
                FilterMatch::Any,
                vec![list(
                    BookListField::Tags,
                    ListOperator::AnyOf,
                    vec![FilterValueId::Number(fantasy)],
                    false,
                )],
            ),
            ..LibraryBookFilter::default()
        }),
        ..LibraryBookQuery::default()
    };
    assert_eq!(titles(&mut library, narrowed).unwrap(), ["Beta"]);
}

#[test]
fn a_group_inside_a_group_is_rejected() {
    let (_directory, mut library) = fixture();
    let sf = tag(&mut library, "sf");
    let nested = query(vec![FilterItem::Group(FilterGroup {
        match_: FilterMatch::All,
        items: vec![FilterItem::Group(FilterGroup {
            match_: FilterMatch::Any,
            items: vec![list(
                BookListField::Tags,
                ListOperator::AnyOf,
                vec![FilterValueId::Number(sf)],
                false,
            )],
        })],
    })]);
    let error = titles(&mut library, nested).unwrap_err();
    assert_eq!(error.code, LibraryErrorCode::InvalidArgument);
    assert_eq!(error.message, "A filter group can't hold another group");

    // Also in a narrowing filter.
    let nested_narrow = LibraryBookQuery {
        narrow: Some(LibraryBookFilter {
            rules: expr(
                FilterMatch::Any,
                vec![FilterItem::Group(FilterGroup {
                    match_: FilterMatch::All,
                    items: vec![FilterItem::Group(FilterGroup {
                        match_: FilterMatch::Any,
                        items: vec![],
                    })],
                })],
            ),
            ..LibraryBookFilter::default()
        }),
        ..LibraryBookQuery::default()
    };
    let error = titles(&mut library, nested_narrow).unwrap_err();
    assert_eq!(error.message, "A filter group can't hold another group");
}

#[test]
fn none_with_all_of_and_values_is_rejected() {
    let (_directory, mut library) = fixture();
    let sf = tag(&mut library, "sf");
    let bad = query(vec![list(
        BookListField::Tags,
        ListOperator::AllOf,
        vec![FilterValueId::Number(sf)],
        true,
    )]);
    let error = titles(&mut library, bad).unwrap_err();
    assert_eq!(error.code, LibraryErrorCode::InvalidArgument);
    assert!(error.message.contains("None"));
}

#[test]
fn filter_expressions_round_trip_through_serde() {
    let expression = FilterExpression {
        match_: FilterMatch::Any,
        items: vec![
            FilterItem::Condition(FilterCondition::List {
                list: BookListField::Tags,
                operator: ListOperator::AnyOf,
                values: vec![FilterValueId::Number(3), FilterValueId::Text("x".into())],
                none: true,
            }),
            FilterItem::Condition(FilterCondition::List {
                list: BookListField::Authors,
                operator: ListOperator::NoneOf,
                values: vec![FilterValueId::Text("7".into())],
                none: false,
            }),
            FilterItem::Condition(FilterCondition::ReadState {
                state: ReadState::Unread,
            }),
            FilterItem::Condition(FilterCondition::Sequence {
                sequence: BookSequence::Standalone,
            }),
            FilterItem::Group(FilterGroup {
                match_: FilterMatch::All,
                items: vec![FilterItem::Condition(FilterCondition::List {
                    list: BookListField::Formats,
                    operator: ListOperator::AllOf,
                    values: vec![FilterValueId::Text("EPUB".into())],
                    none: false,
                })],
            }),
        ],
    };
    let query = LibraryBookQuery {
        rules: Some(expression.clone()),
        ..LibraryBookQuery::default()
    };
    let json = serde_json::to_value(&query).unwrap();
    assert_eq!(json["rules"]["match"], "Any");
    assert_eq!(json["rules"]["items"][0]["kind"], "Condition");
    assert_eq!(json["rules"]["items"][0]["field"], "List");
    assert_eq!(json["rules"]["items"][4]["kind"], "Group");
    assert_eq!(json["rules"]["items"][4]["match"], "All");
    let back: LibraryBookQuery = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(back.rules, Some(expression));
    assert_eq!(serde_json::to_value(&back).unwrap(), json);

    // A filter (narrow) carries the expression too.
    let filter = LibraryBookFilter {
        rules: query.rules.clone(),
        ..LibraryBookFilter::default()
    };
    let back: LibraryBookFilter =
        serde_json::from_value(serde_json::to_value(&filter).unwrap()).unwrap();
    assert_eq!(back.rules, query.rules);

    // FilterPath names the item and an optional condition.
    let request = FilterValuesQuery {
        query: LibraryBookQuery::default(),
        field: BookListField::Tags,
        search: None,
        limit: Some(10),
        at: Some(FilterPath {
            item: 2,
            condition: Some(1),
        }),
    };
    let back: FilterValuesQuery =
        serde_json::from_value(serde_json::to_value(&request).unwrap()).unwrap();
    assert_eq!(back.at, request.at);
}

#[test]
fn old_json_without_rules_still_deserializes() {
    let query: LibraryBookQuery = serde_json::from_value(serde_json::json!({
        "text": null, "hide_read": false, "sort": "TitleAsc",
        "limit": 10, "offset": 0,
        "tag_ids": [1]
    }))
    .unwrap();
    assert!(query.rules.is_none());
    assert_eq!(query.tag_ids, [1]);

    let filter: LibraryBookFilter = serde_json::from_value(serde_json::json!({
        "tag_ids": [1]
    }))
    .unwrap();
    assert!(filter.rules.is_none());

    let request: FilterValuesQuery = serde_json::from_value(serde_json::json!({
        "query": {
            "text": null, "hide_read": false, "sort": "TitleAsc",
            "limit": null, "offset": 0
        },
        "field": "Tags"
    }))
    .unwrap();
    assert!(request.at.is_none());
}
