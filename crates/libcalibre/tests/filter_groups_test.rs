// Tests for BookQuery::rules (BookRules): grouped all/any expressions.
#[allow(dead_code, unused_imports)]
mod common;

use common::setup_with_library;
use diesel::sql_query;
use diesel::sql_types::{Integer, Text};
use diesel::RunQueryDsl;
use libcalibre::{
    BookAdd, BookId, BookListField, BookQuery, BookRules, BookSequence, CustomValueFilter, Library,
    ReadState,
};
use std::collections::HashMap;

fn book(
    title: &str,
    author: &str,
    tags: &[&str],
    language: Option<&str>,
    series: Option<&str>,
) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: vec![author.to_string()],
        tags: Some(tags.iter().map(|tag| (*tag).to_string()).collect()),
        series: series.map(str::to_string),
        series_index: Some(1.0),
        publisher: None,
        publication_date: None,
        rating: None,
        description: None,
        identifiers: HashMap::new(),
        language: language.map(str::to_string),
        file_paths: vec![],
    }
}

fn add_format(lib: &mut Library, book_id: BookId, format: &str) {
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path())
        .expect("failed to open test db");
    sql_query("INSERT INTO data (book, format, uncompressed_size, name) VALUES (?, ?, 1, 'file')")
        .bind::<Integer, _>(book_id.as_i32())
        .bind::<Text, _>(format)
        .execute(&mut conn)
        .expect("failed to insert data row");
}

fn titles(lib: &mut Library, query: BookQuery) -> Vec<String> {
    let page = lib.query_books(query.clone()).unwrap();
    assert_eq!(page.total, page.items.len() as u64);
    let facets = lib.query_book_facets(query).unwrap();
    assert_eq!(facets.total, page.total);
    page.items.into_iter().map(|b| b.title).collect()
}

fn tag(lib: &mut Library, name: &str) -> i32 {
    lib.list_tags()
        .unwrap()
        .into_iter()
        .find(|tag| tag.name == name)
        .expect("tag not found")
        .id
}

fn book_id(lib: &mut Library, title: &str) -> BookId {
    lib.query_books(BookQuery::default())
        .unwrap()
        .items
        .into_iter()
        .find(|book| book.title == title)
        .expect("book not found")
        .id
}

fn leaf(query: BookQuery) -> BookRules {
    BookRules::Query(Box::new(query))
}

fn all(children: Vec<BookRules>) -> BookRules {
    BookRules::All(children)
}

fn any(children: Vec<BookRules>) -> BookRules {
    BookRules::Any(children)
}

fn with_rules(rules: BookRules) -> BookQuery {
    BookQuery {
        rules: Some(rules),
        ..BookQuery::default()
    }
}

/// Four books:
/// - Dune (Herbert; sf, classic; eng; EPUB; series Dune; read)
/// - Earthsea (Le Guin; fantasy, classic; eng; EPUB, PDF; series Earthsea)
/// - Hyperion (Simmons; sf; fra; PDF; series Hyperion)
/// - Emma (Austen; romance; eng; no files; no series)
fn fixture(lib: &mut Library) -> HashMap<&'static str, i32> {
    let dune = lib
        .add_book(book(
            "Dune",
            "Frank Herbert",
            &["sf", "classic"],
            Some("eng"),
            Some("Dune"),
        ))
        .unwrap();
    let earthsea = lib
        .add_book(book(
            "Earthsea",
            "Ursula K. Le Guin",
            &["fantasy", "classic"],
            Some("eng"),
            Some("Earthsea"),
        ))
        .unwrap();
    let hyperion = lib
        .add_book(book(
            "Hyperion",
            "Dan Simmons",
            &["sf"],
            Some("fra"),
            Some("Hyperion"),
        ))
        .unwrap();
    lib.add_book(book("Emma", "Jane Austen", &["romance"], Some("eng"), None))
        .unwrap();
    add_format(lib, dune.id, "EPUB");
    add_format(lib, earthsea.id, "EPUB");
    add_format(lib, earthsea.id, "PDF");
    add_format(lib, hyperion.id, "PDF");
    lib.set_book_read_state(dune.id, true).unwrap();

    let mut ids = HashMap::new();
    for name in ["sf", "classic", "fantasy", "romance"] {
        ids.insert(name, tag(lib, name));
    }
    ids
}

#[test]
fn all_and_any_combine_leaves() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let fantasy = tags["fantasy"];
    let romance = tags["romance"];

    let both = titles(
        &mut lib,
        with_rules(all(vec![
            leaf(BookQuery {
                tag_ids: vec![sf],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                languages: vec!["fra".to_string()],
                ..BookQuery::default()
            }),
        ])),
    );
    assert_eq!(both, ["Hyperion"]);

    let either = titles(
        &mut lib,
        with_rules(any(vec![
            leaf(BookQuery {
                tag_ids: vec![fantasy],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                tag_ids: vec![romance],
                ..BookQuery::default()
            }),
        ])),
    );
    assert_eq!(either, ["Earthsea", "Emma"]);
}

#[test]
fn a_group_of_one_is_its_condition() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];

    let one_all = with_rules(all(vec![all(vec![leaf(BookQuery {
        tag_ids: vec![sf],
        ..BookQuery::default()
    })])]));
    assert_eq!(titles(&mut lib, one_all), ["Dune", "Hyperion"]);

    let one_any = with_rules(any(vec![all(vec![leaf(BookQuery {
        languages: vec!["fra".to_string()],
        ..BookQuery::default()
    })])]));
    assert_eq!(titles(&mut lib, one_any), ["Hyperion"]);
}

#[test]
fn empty_groups_and_expressions_match_everything() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let every = ["Dune", "Earthsea", "Emma", "Hyperion"];

    for rules in [
        all(vec![]),
        any(vec![]),
        all(vec![any(vec![])]),
        any(vec![all(vec![])]),
    ] {
        assert_eq!(
            titles(&mut lib, with_rules(rules.clone())),
            every,
            "{rules:?}"
        );
    }
}

#[test]
fn none_of_inside_an_any_group() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];

    // Books with sf, or books with none of sf: every book.
    let shown = titles(
        &mut lib,
        with_rules(all(vec![any(vec![
            leaf(BookQuery {
                tag_ids: vec![sf],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                excluded_tag_ids: vec![sf],
                ..BookQuery::default()
            }),
        ])])),
    );
    assert_eq!(shown, ["Dune", "Earthsea", "Emma", "Hyperion"]);

    // A none-of is one disjunct, not a filter on the other disjunct.
    let classic = tags["classic"];
    let shown = titles(
        &mut lib,
        with_rules(any(vec![
            leaf(BookQuery {
                excluded_tag_ids: vec![sf],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                tag_ids: vec![classic],
                ..BookQuery::default()
            }),
        ])),
    );
    assert_eq!(shown, ["Dune", "Earthsea", "Emma"]);
}

#[test]
fn none_inside_an_any_group() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];

    // Emma has no series, or any book tagged sf.
    let shown = titles(
        &mut lib,
        with_rules(all(vec![any(vec![
            leaf(BookQuery {
                empty_fields: vec![BookListField::Series],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                tag_ids: vec![sf],
                ..BookQuery::default()
            }),
        ])])),
    );
    assert_eq!(shown, ["Dune", "Emma", "Hyperion"]);
}

#[test]
fn is_not_none_in_a_group() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];

    // Has a file, or is sf: all but Emma (no file, not sf).
    let shown = titles(
        &mut lib,
        with_rules(all(vec![any(vec![
            leaf(BookQuery {
                excluded_empty_fields: vec![BookListField::Formats],
                ..BookQuery::default()
            }),
            leaf(BookQuery {
                tag_ids: vec![sf],
                ..BookQuery::default()
            }),
        ])])),
    );
    assert_eq!(shown, ["Dune", "Earthsea", "Hyperion"]);
}

#[test]
fn a_group_inside_an_all_with_other_conditions() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let classic = tags["classic"];
    let fantasy = tags["fantasy"];

    // Classic AND (French OR fantasy) = Earthsea.
    let shown = titles(
        &mut lib,
        with_rules(all(vec![
            leaf(BookQuery {
                tag_ids: vec![classic],
                ..BookQuery::default()
            }),
            any(vec![
                leaf(BookQuery {
                    languages: vec!["fra".to_string()],
                    ..BookQuery::default()
                }),
                leaf(BookQuery {
                    tag_ids: vec![fantasy],
                    ..BookQuery::default()
                }),
            ]),
        ])),
    );
    assert_eq!(shown, ["Earthsea"]);
}

#[test]
fn rules_and_flat_filters_together() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let fantasy = tags["fantasy"];

    // English AND (sf OR fantasy).
    let shown = titles(
        &mut lib,
        BookQuery {
            languages: vec!["eng".to_string()],
            rules: Some(any(vec![
                leaf(BookQuery {
                    tag_ids: vec![sf],
                    ..BookQuery::default()
                }),
                leaf(BookQuery {
                    tag_ids: vec![fantasy],
                    ..BookQuery::default()
                }),
            ])),
            ..BookQuery::default()
        },
    );
    assert_eq!(shown, ["Dune", "Earthsea"]);
}

#[test]
fn include_and_exclude_ids_with_an_any_expression() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let emma = book_id(&mut lib, "Emma");
    let dune = book_id(&mut lib, "Dune");
    let rules = any(vec![leaf(BookQuery {
        tag_ids: vec![sf],
        ..BookQuery::default()
    })]);

    let picked = titles(
        &mut lib,
        BookQuery {
            include_book_ids: vec![emma],
            rules: Some(rules.clone()),
            ..BookQuery::default()
        },
    );
    assert_eq!(picked, ["Dune", "Emma", "Hyperion"]);

    // Left out wins over both the rules and a pick.
    let left_out = titles(
        &mut lib,
        BookQuery {
            include_book_ids: vec![emma],
            exclude_book_ids: vec![dune, emma],
            rules: Some(rules),
            ..BookQuery::default()
        },
    );
    assert_eq!(left_out, ["Hyperion"]);
}

#[test]
fn narrow_over_an_any_expression() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let romance = tags["romance"];
    let emma = book_id(&mut lib, "Emma");
    let base = |narrow: BookQuery| BookQuery {
        include_book_ids: vec![emma],
        rules: Some(any(vec![leaf(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        })])),
        narrow: Some(Box::new(narrow)),
        ..BookQuery::default()
    };

    // The layer is AND-ed with the whole any expression and the picked book.
    let english = titles(
        &mut lib,
        base(BookQuery {
            languages: vec!["eng".to_string()],
            ..BookQuery::default()
        }),
    );
    assert_eq!(english, ["Dune", "Emma"]);

    // Emma, picked by hand, stays when it matches the layer...
    let picked_in = titles(
        &mut lib,
        base(BookQuery {
            tag_ids: vec![romance],
            ..BookQuery::default()
        }),
    );
    assert_eq!(picked_in, ["Emma"]);

    // ...and goes when it doesn't.
    let picked_out = titles(
        &mut lib,
        base(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        }),
    );
    assert_eq!(picked_out, ["Dune", "Hyperion"]);
}

#[test]
fn text_plus_rules() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let romance = tags["romance"];
    let rules = any(vec![
        leaf(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        }),
        leaf(BookQuery {
            tag_ids: vec![romance],
            ..BookQuery::default()
        }),
    ]);

    let dune = titles(
        &mut lib,
        BookQuery {
            text: Some("dune".to_string()),
            rules: Some(rules.clone()),
            ..BookQuery::default()
        },
    );
    assert_eq!(dune, ["Dune"]);

    let emma = titles(
        &mut lib,
        BookQuery {
            text: Some("emma".to_string()),
            rules: Some(rules.clone()),
            ..BookQuery::default()
        },
    );
    assert_eq!(emma, ["Emma"]);

    // Text is AND-ed with the rules: no match in the text finds nothing,
    // even though the rules alone match.
    assert!(titles(
        &mut lib,
        BookQuery {
            text: Some("no such title".to_string()),
            rules: Some(rules),
            ..BookQuery::default()
        },
    )
    .is_empty());
}

#[test]
fn counts_and_facets_equal_the_page_books() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let fantasy = tags["fantasy"];
    let query = with_rules(any(vec![
        leaf(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        }),
        leaf(BookQuery {
            tag_ids: vec![fantasy],
            ..BookQuery::default()
        }),
    ]));

    let page = lib.query_books(query.clone()).unwrap();
    assert_eq!(page.total, 3);
    let mut shown: Vec<_> = page.items.iter().map(|book| book.title.as_str()).collect();
    shown.sort_unstable();
    assert_eq!(shown, ["Dune", "Earthsea", "Hyperion"]);

    let ignoring_page = lib
        .query_books(BookQuery {
            limit: Some(0),
            ..query.clone()
        })
        .unwrap();
    assert_eq!(ignoring_page.total, page.total);
    assert!(ignoring_page.items.is_empty());

    let facets = lib.query_book_facets(query).unwrap();
    assert_eq!(facets.total, page.total);
    let pairs = |facets: &[libcalibre::ValueFacet]| {
        facets
            .iter()
            .map(|facet| (facet.value.clone(), facet.book_count))
            .collect::<Vec<_>>()
    };
    let languages = pairs(&facets.languages);
    assert_eq!(languages, [("eng".to_string(), 2), ("fra".to_string(), 1)]);
    let mut formats = pairs(&facets.formats);
    formats.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(formats, [("EPUB".to_string(), 2), ("PDF".to_string(), 2)]);
    let tags_facets: HashMap<_, _> = facets
        .tags
        .iter()
        .map(|facet| (facet.name.as_str(), facet.book_count))
        .collect();
    assert_eq!(tags_facets["sf"], 2);
    assert_eq!(tags_facets["classic"], 2);
    assert_eq!(tags_facets["fantasy"], 1);
}

#[test]
fn read_state_and_sequence_in_groups_and_facets() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let classic = tags["classic"];

    // Read state as a top-level all condition: the facet leaves its own
    // choice out, as it does for a flat filter.
    let unread_sf = with_rules(all(vec![
        leaf(BookQuery {
            read_state: Some(ReadState::Unread),
            ..BookQuery::default()
        }),
        leaf(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        }),
    ]));
    assert_eq!(titles(&mut lib, unread_sf.clone()), ["Hyperion"]);
    let facets = lib.query_book_facets(unread_sf).unwrap();
    assert_eq!(facets.total, 1);
    assert_eq!(facets.read, 1);
    assert_eq!(facets.unread, 1);

    // In an any, read state is a condition like any other and is counted
    // as the query has it.
    let any_read_or_classic = with_rules(any(vec![
        leaf(BookQuery {
            read_state: Some(ReadState::Unread),
            ..BookQuery::default()
        }),
        leaf(BookQuery {
            tag_ids: vec![classic],
            ..BookQuery::default()
        }),
    ]));
    let page = lib.query_books(any_read_or_classic.clone()).unwrap();
    assert_eq!(page.total, 4);
    let facets = lib.query_book_facets(any_read_or_classic).unwrap();
    assert_eq!(facets.total, 4);
    assert_eq!(facets.read, 1);
    assert_eq!(facets.unread, 3);

    // Place in series works in an any group too.
    let standalone_or_fantasy = with_rules(any(vec![
        leaf(BookQuery {
            sequence: Some(BookSequence::Standalone),
            ..BookQuery::default()
        }),
        leaf(BookQuery {
            tag_ids: vec![tags["fantasy"]],
            ..BookQuery::default()
        }),
    ]));
    assert_eq!(
        titles(&mut lib, standalone_or_fantasy),
        ["Earthsea", "Emma"]
    );
}

#[test]
fn custom_column_leaf_missing() {
    let (_temp, mut lib) = setup_with_library();
    let tags = fixture(&mut lib);
    let sf = tags["sf"];
    let romance = tags["romance"];
    let missing = || {
        leaf(BookQuery {
            custom_values: vec![CustomValueFilter {
                column_label: "missing".to_string(),
                value_id: 1,
            }],
            ..BookQuery::default()
        })
    };

    // A missing custom column makes that leaf match nothing, not the whole
    // expression: the other disjunct still matches.
    let either = with_rules(any(vec![
        missing(),
        leaf(BookQuery {
            tag_ids: vec![romance],
            ..BookQuery::default()
        }),
    ]));
    assert_eq!(titles(&mut lib, either), ["Emma"]);

    // In an all, a missing leaf leaves nothing.
    let both = with_rules(all(vec![
        leaf(BookQuery {
            tag_ids: vec![sf],
            ..BookQuery::default()
        }),
        missing(),
    ]));
    assert!(titles(&mut lib, both).is_empty());

    // A missing leaf alone matches nothing.
    assert!(titles(&mut lib, with_rules(missing())).is_empty());
}
