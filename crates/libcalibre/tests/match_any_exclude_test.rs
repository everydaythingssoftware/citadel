// Tests for the "any of" and "none of" list filters of Library::query_books
// and Library::query_book_facets.
#[allow(dead_code, unused_imports)]
mod common;

use common::setup_with_library;
use diesel::sql_query;
use diesel::sql_types::{Integer, Text};
use diesel::RunQueryDsl;
use libcalibre::{BookAdd, BookId, BookListField, BookQuery, Library, ReadState};
use std::collections::HashMap;

fn book(title: &str, author: &str, tags: &[&str], language: Option<&str>) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: vec![author.to_string()],
        tags: Some(tags.iter().map(|tag| (*tag).to_string()).collect()),
        series: None,
        series_index: None,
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

/// Titles, sorted by title, checking the page's total and the facets'
/// total agree with the page.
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

/// Four books:
/// - Dune (Herbert; sf, classic; eng; EPUB)
/// - Earthsea (Le Guin; fantasy, classic; eng; EPUB, PDF)
/// - Hyperion (Simmons; sf; fra; PDF)
/// - Emma (Austen; romance; eng; no files)
fn fixture(lib: &mut Library) {
    let dune = lib
        .add_book(book(
            "Dune",
            "Frank Herbert",
            &["sf", "classic"],
            Some("eng"),
        ))
        .unwrap();
    let earthsea = lib
        .add_book(book(
            "Earthsea",
            "Ursula K. Le Guin",
            &["fantasy", "classic"],
            Some("eng"),
        ))
        .unwrap();
    let hyperion = lib
        .add_book(book("Hyperion", "Dan Simmons", &["sf"], Some("fra")))
        .unwrap();
    lib.add_book(book("Emma", "Jane Austen", &["romance"], Some("eng")))
        .unwrap();
    add_format(lib, dune.id, "EPUB");
    add_format(lib, earthsea.id, "EPUB");
    add_format(lib, earthsea.id, "PDF");
    add_format(lib, hyperion.id, "PDF");
}

#[test]
fn tags_default_to_all_of_and_widen_to_any_of() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let fantasy = tag(&mut lib, "fantasy");

    let all = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf, fantasy],
            ..BookQuery::default()
        },
    );
    assert!(all.is_empty());

    let any = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf, fantasy],
            match_any: vec![BookListField::Tags],
            ..BookQuery::default()
        },
    );
    assert_eq!(any, ["Dune", "Earthsea", "Hyperion"]);
}

#[test]
fn excluded_tags_keep_books_with_none_of_them() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let romance = tag(&mut lib, "romance");

    let shown = titles(
        &mut lib,
        BookQuery {
            excluded_tag_ids: vec![sf, romance],
            ..BookQuery::default()
        },
    );
    assert_eq!(shown, ["Earthsea"]);
}

#[test]
fn included_and_excluded_values_combine() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let classic = tag(&mut lib, "classic");
    let fantasy = tag(&mut lib, "fantasy");

    let shown = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![classic],
            excluded_tag_ids: vec![fantasy],
            ..BookQuery::default()
        },
    );
    assert_eq!(shown, ["Dune"]);
}

#[test]
fn any_of_one_list_leaves_the_others_all_of() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let classic = tag(&mut lib, "classic");

    let shown = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf, classic],
            formats: vec!["epub".to_string(), "pdf".to_string()],
            match_any: vec![BookListField::Tags],
            ..BookQuery::default()
        },
    );
    assert_eq!(shown, ["Earthsea"]);
}

#[test]
fn languages_and_formats_take_any_of_and_none_of() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);

    let any_format = titles(
        &mut lib,
        BookQuery {
            formats: vec!["EPUB".to_string(), "pdf".to_string()],
            match_any: vec![BookListField::Formats],
            ..BookQuery::default()
        },
    );
    assert_eq!(any_format, ["Dune", "Earthsea", "Hyperion"]);

    let no_pdf = titles(
        &mut lib,
        BookQuery {
            excluded_formats: vec!["pdf".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(no_pdf, ["Dune", "Emma"]);

    let not_french = titles(
        &mut lib,
        BookQuery {
            excluded_languages: vec!["fra".to_string(), " ".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(not_french, ["Dune", "Earthsea", "Emma"]);

    let either_language = titles(
        &mut lib,
        BookQuery {
            languages: vec!["fra".to_string(), "eng".to_string()],
            match_any: vec![BookListField::Languages],
            ..BookQuery::default()
        },
    );
    assert_eq!(either_language.len(), 4);
}

#[test]
fn authors_take_any_of_and_none_of() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let authors = lib.authors().unwrap();
    let id = |name: &str| {
        authors
            .iter()
            .find(|author| author.name == name)
            .expect("author not found")
            .id
    };
    let herbert = id("Frank Herbert");
    let austen = id("Jane Austen");

    let either = titles(
        &mut lib,
        BookQuery {
            author_ids: vec![herbert, austen],
            match_any: vec![BookListField::Authors],
            ..BookQuery::default()
        },
    );
    assert_eq!(either, ["Dune", "Emma"]);

    let neither = titles(
        &mut lib,
        BookQuery {
            excluded_author_ids: vec![herbert, austen],
            ..BookQuery::default()
        },
    );
    assert_eq!(neither, ["Earthsea", "Hyperion"]);
}

#[test]
fn exclusions_compose_with_text_read_state_and_paging() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let romance = tag(&mut lib, "romance");

    let page = lib
        .query_books(BookQuery {
            excluded_tag_ids: vec![romance],
            read_state: Some(ReadState::Unread),
            limit: Some(2),
            offset: 1,
            ..BookQuery::default()
        })
        .unwrap();
    assert_eq!(page.total, 3);
    let shown: Vec<_> = page.items.into_iter().map(|b| b.title).collect();
    assert_eq!(shown, ["Earthsea", "Hyperion"]);

    let searched = titles(
        &mut lib,
        BookQuery {
            text: Some("e".to_string()),
            excluded_formats: vec!["EPUB".to_string()],
            ..BookQuery::default()
        },
    );
    assert_eq!(searched, ["Emma", "Hyperion"]);
}

#[test]
fn facets_count_within_exclusions() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");

    let facets = lib
        .query_book_facets(BookQuery {
            excluded_tag_ids: vec![sf],
            ..BookQuery::default()
        })
        .unwrap();
    assert_eq!(facets.total, 2);
    let formats: Vec<_> = facets
        .formats
        .iter()
        .map(|facet| (facet.value.as_str(), facet.book_count))
        .collect();
    assert_eq!(formats, [("EPUB", 1), ("PDF", 1)]);
    assert!(facets.tags.iter().all(|facet| facet.id != sf));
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

#[test]
fn included_books_join_the_matches_whatever_the_filters_say() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let emma = book_id(&mut lib, "Emma");

    let shelf = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf],
            include_book_ids: vec![emma],
            ..BookQuery::default()
        },
    );
    assert_eq!(shelf, ["Dune", "Emma", "Hyperion"]);
}

#[test]
fn excluded_books_leave_the_matches_even_when_included() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let dune = book_id(&mut lib, "Dune");
    let emma = book_id(&mut lib, "Emma");

    let shelf = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf],
            include_book_ids: vec![emma],
            exclude_book_ids: vec![dune, emma],
            ..BookQuery::default()
        },
    );
    assert_eq!(shelf, ["Hyperion"]);

    let everything_but = titles(
        &mut lib,
        BookQuery {
            exclude_book_ids: vec![dune],
            ..BookQuery::default()
        },
    );
    assert_eq!(everything_but, ["Earthsea", "Emma", "Hyperion"]);
}

/// A base of sf books plus Emma taken in, less nothing; `narrow` applied
/// over it.
fn narrowed(lib: &mut Library, narrow: BookQuery, exclude: Vec<BookId>) -> Vec<String> {
    let sf = tag(lib, "sf");
    let emma = book_id(lib, "Emma");
    titles(
        lib,
        BookQuery {
            tag_ids: vec![sf],
            include_book_ids: vec![emma],
            exclude_book_ids: exclude,
            narrow: Some(Box::new(narrow)),
            ..BookQuery::default()
        },
    )
}

#[test]
fn an_empty_narrowing_query_keeps_the_base() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    assert_eq!(
        narrowed(&mut lib, BookQuery::default(), vec![]),
        ["Dune", "Emma", "Hyperion"]
    );
}

#[test]
fn narrowing_keeps_an_included_book_only_when_it_matches() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let english = BookQuery {
        languages: vec!["eng".to_string()],
        ..BookQuery::default()
    };
    // Emma, taken in by hand, is English: it stays. Hyperion is French.
    assert_eq!(narrowed(&mut lib, english, vec![]), ["Dune", "Emma"]);
    let french = BookQuery {
        languages: vec!["fra".to_string()],
        ..BookQuery::default()
    };
    // Emma doesn't match the narrowing filter: taken in by hand or not, it goes.
    assert_eq!(narrowed(&mut lib, french, vec![]), ["Hyperion"]);
}

#[test]
fn narrowing_by_text_applies_to_included_books_too() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let text = |text: &str| BookQuery {
        text: Some(text.to_string()),
        ..BookQuery::default()
    };
    assert_eq!(narrowed(&mut lib, text("em"), vec![]), ["Emma"]);
    assert_eq!(narrowed(&mut lib, text("dune"), vec![]), ["Dune"]);
    assert!(narrowed(&mut lib, text("earthsea"), vec![]).is_empty());
}

#[test]
fn excluded_books_stay_out_whatever_the_narrowing_query_says() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let dune = book_id(&mut lib, "Dune");
    let emma = book_id(&mut lib, "Emma");
    let everything_english = BookQuery {
        languages: vec!["eng".to_string()],
        include_book_ids: vec![dune],
        ..BookQuery::default()
    };
    assert!(narrowed(&mut lib, everything_english, vec![dune, emma]).is_empty());
}

#[test]
fn narrowing_rules_alone_keeps_the_books_both_match() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let rules_only = titles(
        &mut lib,
        BookQuery {
            tag_ids: vec![sf],
            narrow: Some(Box::new(BookQuery {
                languages: vec!["eng".to_string()],
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        },
    );
    assert_eq!(rules_only, ["Dune"]);
}

#[test]
fn rules_and_included_books_alone_still_combine_by_or() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let emma = book_id(&mut lib, "Emma");
    let only_included = titles(
        &mut lib,
        BookQuery {
            include_book_ids: vec![emma],
            narrow: Some(Box::new(BookQuery::default())),
            // A filter no book matches: only the included book shows.
            tag_ids: vec![-1],
            ..BookQuery::default()
        },
    );
    assert_eq!(only_included, ["Emma"]);
}

#[test]
fn facets_count_the_narrowed_books() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let emma = book_id(&mut lib, "Emma");
    let facets = lib
        .query_book_facets(BookQuery {
            tag_ids: vec![sf],
            include_book_ids: vec![emma],
            narrow: Some(Box::new(BookQuery {
                languages: vec!["eng".to_string()],
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        })
        .unwrap();
    assert_eq!(facets.total, 2);
    let languages: Vec<_> = facets.languages.iter().map(|l| l.value.as_str()).collect();
    assert_eq!(languages, ["eng"]);
}

#[test]
fn field_values_come_from_the_narrowed_books() {
    let (_temp, mut lib) = setup_with_library();
    fixture(&mut lib);
    let sf = tag(&mut lib, "sf");
    let emma = book_id(&mut lib, "Emma");
    let query = BookQuery {
        tag_ids: vec![sf],
        include_book_ids: vec![emma],
        narrow: Some(Box::new(BookQuery {
            languages: vec!["eng".to_string()],
            ..BookQuery::default()
        })),
        ..BookQuery::default()
    };
    let tags: Vec<_> = lib
        .query_field_values(&query, BookListField::Tags, None, None)
        .unwrap()
        .into_iter()
        .map(|value| value.name)
        .collect();
    assert_eq!(tags, ["classic", "romance", "sf"]);
}
