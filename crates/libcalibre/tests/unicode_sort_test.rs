// Tests for the Unicode sort order of titles and names.
#[allow(dead_code, unused_imports)]
mod common;

use std::collections::HashMap;

use common::setup_with_library;
use diesel::prelude::*;
use diesel::sql_query;
use diesel::sql_types::BigInt;
use libcalibre::{
    BookAdd, BookQuery, BookSortOrder, CatalogFacetKind, CustomColumnKind, CustomColumnSpec,
    CustomValue, Library,
};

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

fn tagged(title: &str, tags: &[&str]) -> BookAdd {
    BookAdd {
        tags: Some(tags.iter().map(|tag| (*tag).to_string()).collect()),
        ..book(title, &[])
    }
}

fn sorted_titles(lib: &mut Library, sort: BookSortOrder) -> Vec<String> {
    lib.query_books(BookQuery {
        sort,
        ..BookQuery::default()
    })
    .unwrap()
    .items
    .into_iter()
    .map(|book| book.title)
    .collect()
}

/// The tags of the screenshot in issue 253, in code point order.
const CYRILLIC_TAGS: [&str; 6] = ["Ё", "АБВ", "Я", "а", "б", "в"];

const CYRILLIC_TAGS_SORTED: [&str; 6] = ["а", "АБВ", "б", "в", "Ё", "Я"];

const FRENCH_TITLES: [&str; 5] = [
    "Œuvres complètes",
    "Zadig",
    "Éloge de l'ombre",
    "Bel-Ami",
    "À rebours",
];

const FRENCH_TITLES_SORTED: [&str; 5] = [
    "À rebours",
    "Bel-Ami",
    "Éloge de l'ombre",
    "Œuvres complètes",
    "Zadig",
];

fn add_french_titles(lib: &mut Library) {
    for title in FRENCH_TITLES {
        lib.add_book(book(title, &[])).unwrap();
    }
}

#[test]
fn list_tags_sorts_cyrillic_by_the_alphabet() {
    let (_temp, mut lib) = setup_with_library();
    for (n, tag) in CYRILLIC_TAGS.into_iter().enumerate() {
        lib.add_book(tagged(&format!("Book {n}"), &[tag])).unwrap();
    }

    let tags = lib.list_tags().unwrap();
    let names: Vec<&str> = tags.iter().map(|tag| tag.name.as_str()).collect();
    assert_eq!(names, CYRILLIC_TAGS_SORTED);
}

#[test]
fn get_book_sorts_its_tags_by_the_alphabet() {
    let (_temp, mut lib) = setup_with_library();
    let added = lib.add_book(tagged("Book", &CYRILLIC_TAGS)).unwrap();

    assert_eq!(lib.get_book(added.id).unwrap().tags, CYRILLIC_TAGS_SORTED);
}

#[test]
fn book_page_sorts_the_tags_of_each_book_by_the_alphabet() {
    let (_temp, mut lib) = setup_with_library();
    lib.add_book(tagged("Book", &CYRILLIC_TAGS)).unwrap();

    let page = lib.query_books(BookQuery::default()).unwrap();
    assert_eq!(page.items[0].tags, CYRILLIC_TAGS_SORTED);
}

#[test]
fn title_sort_puts_accented_capitals_among_their_letters() {
    let (_temp, mut lib) = setup_with_library();
    add_french_titles(&mut lib);

    assert_eq!(
        sorted_titles(&mut lib, BookSortOrder::TitleAsc),
        FRENCH_TITLES_SORTED
    );
}

#[test]
fn title_sort_descending_reverses_the_alphabetical_order() {
    let (_temp, mut lib) = setup_with_library();
    add_french_titles(&mut lib);

    let mut expected = FRENCH_TITLES_SORTED;
    expected.reverse();
    assert_eq!(sorted_titles(&mut lib, BookSortOrder::TitleDesc), expected);
}

#[test]
fn series_order_breaks_index_ties_by_the_alphabetical_title_order() {
    let (_temp, mut lib) = setup_with_library();
    // A book with no series stores the series index 1, thus all five tie.
    add_french_titles(&mut lib);

    assert_eq!(
        sorted_titles(&mut lib, BookSortOrder::SeriesIndexAsc),
        FRENCH_TITLES_SORTED
    );
}

#[test]
fn author_sort_orders_cyrillic_surnames_by_the_alphabet() {
    let (_temp, mut lib) = setup_with_library();
    // The titles sort in a different order from the authors, thus a title
    // order cannot satisfy the assertions.
    for (title, author) in [
        ("One", "Пётр Жуков"),
        ("Two", "Анна Абрамова"),
        ("Three", "Олег Яковлев"),
        ("Four", "Иван Ёлкин"),
    ] {
        lib.add_book(book(title, &[author])).unwrap();
    }

    assert_eq!(
        sorted_titles(&mut lib, BookSortOrder::AuthorAsc),
        ["Two", "Four", "One", "Three"]
    );
    assert_eq!(
        sorted_titles(&mut lib, BookSortOrder::AuthorDesc),
        ["Three", "One", "Four", "Two"]
    );
}

#[test]
fn list_series_sorts_accented_names_among_their_letters() {
    let (_temp, mut lib) = setup_with_library();
    for name in ["Zénith", "Élan", "Avenir"] {
        lib.add_book(BookAdd {
            series: Some(name.to_string()),
            series_index: Some(1.0),
            ..book(name, &[])
        })
        .unwrap();
    }

    let series = lib.list_series().unwrap();
    let names: Vec<&str> = series.iter().map(|s| s.name.as_str()).collect();
    assert_eq!(names, ["Avenir", "Élan", "Zénith"]);
}

#[test]
fn list_publishers_sorts_accented_names_among_their_letters() {
    let (_temp, mut lib) = setup_with_library();
    for name in ["Gallimard", "Éditions du Seuil", "Albin Michel"] {
        lib.add_book(BookAdd {
            publisher: Some(name.to_string()),
            ..book(name, &[])
        })
        .unwrap();
    }

    let publishers = lib.list_publishers().unwrap();
    let names: Vec<&str> = publishers.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["Albin Michel", "Éditions du Seuil", "Gallimard"]);
}

#[test]
fn list_custom_column_values_sorts_cyrillic_by_the_alphabet() {
    let (_temp, mut lib) = setup_with_library();
    let added = lib.add_book(book("Book", &[])).unwrap();
    let column = lib
        .create_custom_column(CustomColumnSpec {
            label: "genre".to_string(),
            name: "Genre".to_string(),
            kind: CustomColumnKind::Text,
            is_multiple: true,
            enum_values: Vec::new(),
            display: None,
        })
        .unwrap()
        .id;
    let values = ["Яблоко", "жук", "Ёж", "Арбуз"]
        .map(str::to_string)
        .to_vec();
    lib.set_custom_value(added.id, column, Some(CustomValue::TextMultiple(values)))
        .unwrap();

    let listed = lib.list_custom_column_values("genre").unwrap();
    let names: Vec<&str> = listed.iter().map(|value| value.name.as_str()).collect();
    assert_eq!(names, ["Арбуз", "Ёж", "жук", "Яблоко"]);
}

#[test]
fn catalog_facets_sort_cyrillic_by_the_alphabet() {
    let (temp, mut lib) = setup_with_library();
    // A facet counts only the books with a file in the library.
    let source = temp.path().join("source.epub");
    std::fs::write(&source, b"epub").unwrap();
    for tag in ["Я", "б", "Ё", "А"] {
        lib.add_book(BookAdd {
            file_paths: vec![source.clone()],
            ..tagged(tag, &[tag])
        })
        .unwrap();
    }

    let facets = lib.catalog_facets(CatalogFacetKind::Tags).unwrap();
    let names: Vec<&str> = facets.iter().map(|facet| facet.name.as_str()).collect();
    assert_eq!(names, ["А", "б", "Ё", "Я"]);
}

#[test]
fn read_only_library_sorts_by_the_alphabet() {
    let (temp, mut lib) = setup_with_library();
    for (n, tag) in CYRILLIC_TAGS.into_iter().enumerate() {
        lib.add_book(tagged(&format!("Book {n}"), &[tag])).unwrap();
    }
    drop(lib);

    let mut read_only = Library::open_read_only(temp.path()).unwrap();
    let tags = read_only.list_tags().unwrap();
    let names: Vec<&str> = tags.iter().map(|tag| tag.name.as_str()).collect();
    assert_eq!(names, CYRILLIC_TAGS_SORTED);
}

#[test]
fn author_sort_puts_a_book_with_no_author_first() {
    let (_temp, mut lib) = setup_with_library();
    lib.add_book(book("Signed", &["Анна Абрамова"])).unwrap();
    // add_book links "Unknown" to a book with no author, thus remove the link
    // in SQL. With no link, the author sort expression is NULL.
    let anonymous = lib.add_book(book("Anonymous", &["Someone"])).unwrap();
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path()).unwrap();
    sql_query("DELETE FROM books_authors_link WHERE book = ?")
        .bind::<diesel::sql_types::Integer, _>(anonymous.id.as_i32())
        .execute(&mut conn)
        .unwrap();

    assert_eq!(
        sorted_titles(&mut lib, BookSortOrder::AuthorAsc),
        ["Anonymous", "Signed"]
    );
}

#[test]
fn collation_key_sorts_text_that_is_not_utf8() {
    #[derive(QueryableByName)]
    struct Hex {
        #[diesel(sql_type = diesel::sql_types::Text)]
        hex: String,
    }

    // SQLite does not check the UTF-8 of a TEXT value. A bad byte counts as
    // U+FFFD, thus "a\xFF" sorts before "b", and the query does not fail.
    let mut conn = libcalibre::__internals::establish_connection(":memory:").unwrap();
    let rows: Vec<Hex> = sql_query(
        "WITH names(name) AS (VALUES ('c'), (CAST(x'61FF' AS TEXT)), ('b')) \
         SELECT hex(name) AS hex FROM names ORDER BY collation_key(name)",
    )
    .load(&mut conn)
    .unwrap();
    let hex: Vec<&str> = rows.iter().map(|row| row.hex.as_str()).collect();
    assert_eq!(hex, ["61FF", "62", "63"]);
}

#[test]
fn no_schema_object_calls_collation_key() {
    #[derive(QueryableByName)]
    struct Count {
        #[diesel(sql_type = BigInt)]
        count: i64,
    }

    let (_temp, mut lib) = setup_with_library();
    lib.create_custom_column(CustomColumnSpec {
        label: "genre".to_string(),
        name: "Genre".to_string(),
        kind: CustomColumnKind::Text,
        is_multiple: true,
        enum_values: Vec::new(),
        display: None,
    })
    .unwrap();
    lib.add_book(tagged("Book", &CYRILLIC_TAGS)).unwrap();

    // Calibre opens the same database and does not have the function. A
    // table, index, view or trigger that calls it breaks the library there.
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path()).unwrap();
    let found: Count = sql_query(
        "SELECT count(*) AS count FROM sqlite_master \
         WHERE instr(lower(sql), 'collation_key') > 0",
    )
    .get_result(&mut conn)
    .unwrap();
    assert_eq!(found.count, 0);
}
