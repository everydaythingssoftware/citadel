//! The Filter menu's values for the books in view: what is in scope, the
//! any-of and all-of rule, searching the values, and that an edit is seen
//! at once.

mod support;

use std::collections::HashMap;

use citadel_core::{
    contracts::{
        BookListField, BookSortOrder, BookViewInclude, BookViewQuery, FilterCondition,
        FilterExpression, FilterGroup, FilterItem, FilterMatch, FilterPath, FilterValue,
        FilterValueId, FilterValuePage, FilterValuesQuery, LibraryBookFilter, LibraryBookQuery,
        ListOperator, SubjectViewKind, SubjectViewQuery,
    },
    error::LibraryErrorCode,
    filter_values::{scope_for, with_no_value, FilterValueCache},
    library::{BookPageCache, LibraryService},
    AssetUrlBuilder,
};
use libcalibre::{
    BookAdd, BookId, BookQuery, BookRules, BookSequence, BookUpdate, Library, ReadState,
};
use support::synthetic_library::{self, Rng, Shape, FORMATS, LANGUAGES};

fn book(title: &str, authors: &[&str], tags: &[&str], series: Option<&str>) -> BookAdd {
    BookAdd {
        title: title.into(),
        author_names: authors.iter().map(|name| (*name).into()).collect(),
        tags: Some(tags.iter().map(|tag| (*tag).into()).collect()),
        series: series.map(Into::into),
        series_index: Some(1.0),
        publisher: None,
        publication_date: None,
        rating: None,
        description: None,
        identifiers: HashMap::new(),
        language: Some("eng".into()),
        file_paths: vec![],
    }
}

struct Fixture {
    _directory: tempfile::TempDir,
    library: Library,
    cache: FilterValueCache,
    ids: HashMap<&'static str, String>,
}

/// - Leviathan Wakes (James S. A. Corey; sf, space; The Expanse)
/// - Caliban's War (James S. A. Corey; sf, war; The Expanse)
/// - The Dragon's Path (Daniel Abraham; fantasy; The Dagger and the Coin)
/// - Deep Work (Cal Newport; productivity)
/// - The Long Way (Becky Chambers, Daniel Abraham; sf, cozy)
fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path()).unwrap();
    let mut ids = HashMap::new();
    for (key, add) in [
        (
            "leviathan",
            book(
                "Leviathan Wakes",
                &["James S. A. Corey"],
                &["sf", "space"],
                Some("The Expanse"),
            ),
        ),
        (
            "caliban",
            book(
                "Caliban's War",
                &["James S. A. Corey"],
                &["sf", "war"],
                Some("The Expanse"),
            ),
        ),
        (
            "dragon",
            book(
                "The Dragon's Path",
                &["Daniel Abraham"],
                &["fantasy"],
                Some("The Dagger and the Coin"),
            ),
        ),
        (
            "deep",
            book("Deep Work", &["Cal Newport"], &["productivity"], None),
        ),
        (
            "long",
            book(
                "The Long Way",
                &["Becky Chambers", "Daniel Abraham"],
                &["sf", "cozy"],
                None,
            ),
        ),
    ] {
        ids.insert(key, library.add_book(add).unwrap().id.as_i32().to_string());
    }
    for author in library.authors().unwrap() {
        let key = match author.name.as_str() {
            "James S. A. Corey" => "corey",
            "Daniel Abraham" => "abraham",
            "Cal Newport" => "newport",
            "Becky Chambers" => "chambers",
            _ => continue,
        };
        ids.insert(key, author.id.as_i32().to_string());
    }
    for tag in library.list_tags().unwrap() {
        let key = match tag.name.as_str() {
            "sf" => "sf",
            "space" => "space",
            "cozy" => "cozy",
            _ => continue,
        };
        ids.insert(key, tag.id.to_string());
    }
    Fixture {
        _directory: directory,
        library,
        cache: FilterValueCache::new(),
        ids,
    }
}

impl Fixture {
    fn id(&self, key: &str) -> String {
        self.ids[key].clone()
    }

    fn tag(&self, key: &str) -> i32 {
        self.ids[key].parse().unwrap()
    }

    fn page(
        &mut self,
        query: LibraryBookQuery,
        field: BookListField,
        search: Option<&str>,
        limit: Option<u32>,
    ) -> FilterValuePage {
        self.page_at(query, field, None, search, limit)
    }

    fn page_at(
        &mut self,
        query: LibraryBookQuery,
        field: BookListField,
        at: Option<FilterPath>,
        search: Option<&str>,
        limit: Option<u32>,
    ) -> FilterValuePage {
        LibraryService::new(&mut self.library, &AssetUrlBuilder)
            .list_filter_values(
                &self.cache,
                FilterValuesQuery {
                    query,
                    field,
                    search: search.map(Into::into),
                    limit,
                    at,
                },
            )
            .unwrap()
    }

    fn names(&mut self, query: LibraryBookQuery, field: BookListField) -> Vec<String> {
        names(&self.page(query, field, None, None).values)
    }

    fn fields(&mut self, query: LibraryBookQuery) -> Vec<BookListField> {
        LibraryService::new(&mut self.library, &AssetUrlBuilder)
            .list_filter_fields(&self.cache, query)
            .unwrap()
    }
}

fn names(values: &[FilterValue]) -> Vec<String> {
    values.iter().map(|value| value.name.clone()).collect()
}

fn by_author(id: String) -> LibraryBookQuery {
    LibraryBookQuery {
        author_ids: vec![id],
        ..LibraryBookQuery::default()
    }
}

#[test]
fn an_authors_page_lists_only_the_values_of_their_books() {
    let mut f = fixture();
    let corey = by_author(f.id("corey"));
    assert_eq!(
        f.names(corey.clone(), BookListField::Authors),
        ["James S. A. Corey"]
    );
    assert_eq!(
        f.names(corey.clone(), BookListField::Series),
        ["The Expanse"]
    );
    assert_eq!(
        f.names(corey.clone(), BookListField::Tags),
        ["sf", "space", "war"]
    );
    assert_eq!(
        f.names(corey.clone(), BookListField::Languages),
        ["English"]
    );
    assert!(f.names(corey.clone(), BookListField::Publishers).is_empty());
    assert!(f.names(corey.clone(), BookListField::Formats).is_empty());
    assert_eq!(
        f.fields(corey),
        [
            BookListField::Authors,
            BookListField::Series,
            BookListField::Tags,
            BookListField::Languages
        ]
    );

    // Co-authors are in view; authors sort by sort name.
    assert_eq!(
        f.names(by_author(f.id("abraham")), BookListField::Authors),
        ["Daniel Abraham", "Becky Chambers"]
    );
}

#[test]
fn the_values_carry_the_ids_the_query_lists_take() {
    let mut f = fixture();
    let page = f.page(by_author(f.id("corey")), BookListField::Authors, None, None);
    assert_eq!(page.values[0].value, FilterValueId::Text(f.id("corey")));
    let page = f.page(by_author(f.id("corey")), BookListField::Tags, None, None);
    assert_eq!(page.values[0].value, FilterValueId::Number(f.tag("sf")));
    let page = f.page(
        by_author(f.id("corey")),
        BookListField::Languages,
        None,
        None,
    );
    assert_eq!(page.values[0].value, FilterValueId::Text("eng".into()));
}

#[test]
fn a_shelf_takes_its_added_books_in_and_its_left_out_books_out() {
    let mut f = fixture();
    let shelf = LibraryBookQuery {
        tag_ids: vec![f.tag("sf")],
        include_book_ids: vec![f.id("deep")],
        exclude_book_ids: vec![f.id("long")],
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        f.names(shelf.clone(), BookListField::Authors),
        ["James S. A. Corey", "Cal Newport"]
    );
    assert_eq!(
        f.names(shelf, BookListField::Tags),
        ["productivity", "sf", "space", "war"]
    );
}

#[test]
fn a_search_scopes_the_values_to_the_books_it_finds() {
    let mut f = fixture();
    let search = LibraryBookQuery {
        text: Some("LEVIATHAN".into()),
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        f.names(search.clone(), BookListField::Tags),
        ["sf", "space"]
    );
    // Author and series names are searched too.
    let search = LibraryBookQuery {
        text: Some("dagger".into()),
        ..LibraryBookQuery::default()
    };
    assert_eq!(f.names(search, BookListField::Authors), ["Daniel Abraham"]);
}

#[test]
fn any_of_widens_its_own_field_and_all_of_narrows_it() {
    let mut f = fixture();
    let all_of = LibraryBookQuery {
        tag_ids: vec![f.tag("sf")],
        ..LibraryBookQuery::default()
    };
    // All of: only tags on books that are sf as well.
    assert_eq!(
        f.names(all_of.clone(), BookListField::Tags),
        ["cozy", "sf", "space", "war"]
    );
    let any_of = LibraryBookQuery {
        match_any: vec![BookListField::Tags],
        ..all_of.clone()
    };
    // Any of: every tag the rest of the query keeps, to widen the choice.
    assert_eq!(
        f.names(any_of.clone(), BookListField::Tags),
        ["cozy", "fantasy", "productivity", "sf", "space", "war"]
    );
    // Other fields still see only the books in view.
    assert_eq!(
        f.names(any_of.clone(), BookListField::Authors),
        f.names(all_of, BookListField::Authors)
    );
    // Left-out values stay left out, any of or not.
    let leaving_out = LibraryBookQuery {
        excluded_tag_ids: vec![f.tag("space")],
        ..any_of
    };
    assert_eq!(
        f.names(leaving_out, BookListField::Tags),
        ["cozy", "fantasy", "productivity", "sf", "war"]
    );
}

#[test]
fn an_authors_page_does_not_widen_to_other_authors_unless_any_of() {
    let mut f = fixture();
    let page = LibraryBookQuery {
        author_ids: vec![f.id("abraham"), f.id("chambers")],
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        f.names(page.clone(), BookListField::Authors),
        ["Daniel Abraham", "Becky Chambers"]
    );
    let widened = LibraryBookQuery {
        match_any: vec![BookListField::Authors],
        ..page
    };
    assert_eq!(f.names(widened, BookListField::Authors).len(), 4);
}

#[test]
fn an_empty_scope_has_no_values_and_no_fields() {
    let mut f = fixture();
    let nothing = LibraryBookQuery {
        text: Some("no such book".into()),
        ..LibraryBookQuery::default()
    };
    for field in [
        BookListField::Authors,
        BookListField::Series,
        BookListField::Tags,
        BookListField::Publishers,
        BookListField::Languages,
        BookListField::Formats,
    ] {
        assert!(f.names(nothing.clone(), field).is_empty());
    }
    assert!(f.fields(nothing).is_empty());
    // A value that doesn't exist, all of: nothing matches.
    let unknown = LibraryBookQuery {
        tag_ids: vec![9999],
        ..LibraryBookQuery::default()
    };
    assert!(f.fields(unknown).is_empty());
}

#[test]
fn a_search_within_the_values_puts_the_best_matches_first() {
    let mut f = fixture();
    let everything = LibraryBookQuery::default();
    // The names starting with "c" come first, then those with a word
    // starting with "c", each by sort name; "Daniel Abraham" has no "c".
    assert_eq!(
        names(
            &f.page(everything.clone(), BookListField::Authors, Some("c"), None)
                .values
        ),
        ["Cal Newport", "Becky Chambers", "James S. A. Corey"]
    );
    let page = f.page(
        everything.clone(),
        BookListField::Authors,
        Some("  CO "),
        None,
    );
    assert_eq!(names(&page.values), ["James S. A. Corey"]);
    let page = f.page(everything.clone(), BookListField::Tags, None, Some(2));
    assert_eq!(names(&page.values), ["cozy", "fantasy"]);
    assert!(page.more);
    let page = f.page(everything, BookListField::Tags, Some("sp"), Some(1));
    assert_eq!(names(&page.values), ["space"]);
    assert!(!page.more);
}

#[test]
fn an_edit_shows_in_the_next_answer() {
    let mut f = fixture();
    let corey = by_author(f.id("corey"));
    assert_eq!(
        f.names(corey.clone(), BookListField::Tags),
        ["sf", "space", "war"]
    );
    let leviathan = BookId(f.id("leviathan").parse().unwrap());
    f.library
        .update_book(
            leviathan,
            BookUpdate {
                tags: Some(vec!["sf".into(), "mystery".into()]),
                publisher: Some("Orbit".into()),
                ..BookUpdate::default()
            },
        )
        .unwrap();
    assert_eq!(
        f.names(corey.clone(), BookListField::Tags),
        ["mystery", "sf", "war"]
    );
    assert_eq!(f.names(corey.clone(), BookListField::Publishers), ["Orbit"]);
    assert!(f.fields(corey.clone()).contains(&BookListField::Publishers));

    // A read state is an edit too.
    let unread = LibraryBookQuery {
        read_state: Some(citadel_core::contracts::ReadState::Unread),
        ..corey.clone()
    };
    assert_eq!(f.names(unread.clone(), BookListField::Tags).len(), 3);
    f.library.set_book_read_state(leviathan, true).unwrap();
    assert_eq!(f.names(unread, BookListField::Tags), ["sf", "war"]);

    // So is a write by another connection, such as Calibre's.
    let mut other = Library::open(f.library.library_path()).unwrap();
    other
        .add_book(book(
            "Abaddon's Gate",
            &["James S. A. Corey"],
            &["horror"],
            None,
        ))
        .unwrap();
    drop(other);
    assert_eq!(
        f.names(corey, BookListField::Tags),
        ["horror", "mystery", "sf", "war"]
    );
}

#[test]
fn the_index_is_reused_while_nothing_changes() {
    let mut f = fixture();
    let first = f.cache.index(&mut f.library).unwrap();
    let second = f.cache.index(&mut f.library).unwrap();
    assert!(std::sync::Arc::ptr_eq(&first, &second));
    let other = FilterValueCache::new();
    let mut reopened = Library::open(f.library.library_path()).unwrap();
    let third = other.index(&mut reopened).unwrap();
    assert!(!std::sync::Arc::ptr_eq(&first, &third));
}

/// A random leaf query over a generated library, of every kind the page builds.
fn random_base_query(rng: &mut Rng, shape: Shape, books: usize) -> BookQuery {
    let mut query = BookQuery::default();
    let pick = |rng: &mut Rng, n: usize| -> Vec<i32> {
        let count = match rng.below(10) {
            0..=5 => 0,
            6..=8 => 1,
            _ => 2,
        };
        (0..count).map(|_| 1 + rng.skewed(n) as i32).collect()
    };
    let codes = |rng: &mut Rng, list: &[&str]| -> Vec<String> {
        let count = match rng.below(10) {
            0..=6 => 0,
            7..=8 => 1,
            _ => 2,
        };
        (0..count)
            .map(|_| {
                let code = list[rng.below(list.len())];
                match rng.below(4) {
                    0 => code.to_ascii_lowercase(),
                    1 => format!(" {code} "),
                    _ => code.to_string(),
                }
            })
            .collect()
    };
    query.author_ids = pick(rng, shape.authors + 1)
        .into_iter()
        .map(libcalibre::AuthorId)
        .collect();
    query.excluded_author_ids = pick(rng, shape.authors)
        .into_iter()
        .map(libcalibre::AuthorId)
        .collect();
    query.series_ids = pick(rng, shape.series);
    query.excluded_series_ids = pick(rng, shape.series);
    query.tag_ids = pick(rng, shape.tags);
    query.excluded_tag_ids = pick(rng, shape.tags);
    query.publisher_ids = pick(rng, shape.publishers);
    query.excluded_publisher_ids = pick(rng, shape.publishers);
    query.languages = codes(rng, &LANGUAGES);
    query.excluded_languages = codes(rng, &LANGUAGES);
    query.formats = codes(rng, &FORMATS);
    query.excluded_formats = codes(rng, &FORMATS);
    for field in [
        libcalibre::BookListField::Authors,
        libcalibre::BookListField::Series,
        libcalibre::BookListField::Tags,
        libcalibre::BookListField::Publishers,
        libcalibre::BookListField::Languages,
        libcalibre::BookListField::Formats,
    ] {
        if rng.chance(40) {
            query.match_any.push(field);
        }
        if rng.chance(6) {
            query.empty_fields.push(field);
        }
        if rng.chance(6) {
            query.excluded_empty_fields.push(field);
        }
    }
    if rng.chance(25) {
        let words = [
            "the", "night", "lantern", "e", "IRON", "writer1", "cycle 3", "x",
        ];
        query.text = Some(words[rng.below(words.len())].to_string());
    }
    query.sequence = match rng.below(8) {
        0 => Some(BookSequence::FirstInSeries),
        1 => Some(BookSequence::InSeries),
        2 => Some(BookSequence::Standalone),
        _ => None,
    };
    query.read_state = match rng.below(6) {
        0 => Some(ReadState::Read),
        1 => Some(ReadState::Unread),
        _ => None,
    };
    query.hide_read = rng.chance(10);
    if rng.chance(20) {
        query.include_book_ids = (0..3)
            .map(|_| BookId(1 + rng.below(books) as i32))
            .collect();
    }
    if rng.chance(20) {
        query.exclude_book_ids = (0..3)
            .map(|_| BookId(1 + rng.below(books) as i32))
            .collect();
    }
    query
}

fn random_leaf(rng: &mut Rng, shape: Shape, books: usize) -> BookRules {
    BookRules::Query(Box::new(random_base_query(rng, shape, books)))
}

fn random_group(rng: &mut Rng, shape: Shape, books: usize, depth: usize) -> BookRules {
    let count = rng.below(4);
    let mut children = Vec::with_capacity(count);
    for _ in 0..count {
        if depth > 0 && rng.chance(25) {
            children.push(random_group(rng, shape, books, depth - 1));
        } else {
            children.push(random_leaf(rng, shape, books));
        }
    }
    if rng.chance(50) {
        BookRules::All(children)
    } else {
        BookRules::Any(children)
    }
}

fn random_rules(rng: &mut Rng, shape: Shape, books: usize) -> BookRules {
    match rng.below(5) {
        0 => random_leaf(rng, shape, books),
        _ => random_group(rng, shape, books, 1),
    }
}

/// A random query, with rules and narrowed by another a third of the time.
fn random_query(rng: &mut Rng, shape: Shape, books: usize) -> BookQuery {
    let mut query = random_base_query(rng, shape, books);
    if rng.chance(60) {
        query.rules = Some(random_rules(rng, shape, books));
    }
    query
}

/// A random query, narrowed by another a third of the time.
fn random_narrowed_query(rng: &mut Rng, shape: Shape, books: usize) -> BookQuery {
    let mut query = random_query(rng, shape, books);
    if rng.chance(33) {
        query.narrow = Some(Box::new(random_query(rng, shape, books)));
    }
    query
}

/// The in-memory index answers every query as libcalibre's SQL does: the
/// same books, and the same values in the same order.
#[test]
fn the_index_agrees_with_the_sql_queries() {
    let directory = tempfile::tempdir().unwrap();
    let shape = Shape {
        books: 400,
        authors: 60,
        series: 25,
        tags: 40,
        publishers: 12,
    };
    synthetic_library::generate(directory.path(), shape, 7);
    let mut library = Library::open(directory.path()).unwrap();
    let cache = FilterValueCache::new();
    let index = cache.index(&mut library).unwrap();
    assert_eq!(index.book_count(), shape.books);
    let mut rng = Rng::new(99);
    let mut nonempty = 0;
    for round in 0..400 {
        let query = random_narrowed_query(&mut rng, shape, shape.books);
        let mut expected: Vec<i32> = library
            .query_books(query.clone())
            .unwrap()
            .items
            .iter()
            .map(|book| book.id.as_i32())
            .collect();
        expected.sort_unstable();
        let matched = index.matching(&query).unwrap();
        let found: Vec<i32> = index
            .book_ids(&matched)
            .iter()
            .map(|id| id.as_i32())
            .collect();
        assert_eq!(found, expected, "round {round}: {query:?}");
        if !expected.is_empty() {
            nonempty += 1;
        }
        let field = citadel_core::filter_values::VALUE_FIELDS[rng.below(6)];
        let search = ["", "e", "the", "writer2", "EPUB", "Cycle"][rng.below(6)];
        let search = (!search.is_empty()).then_some(search);
        let limit = [None, Some(1), Some(5)][rng.below(3)];
        let expected = library
            .query_field_values(&scope_for(&query, field), field, search, limit)
            .unwrap();
        let found = index.values(&query, field, search, limit).unwrap();
        assert_eq!(
            found.values, expected,
            "round {round}: {field:?} {search:?} {query:?}"
        );
        let mut empty = with_no_value(&scope_for(&query, field), field);
        empty.limit = Some(0);
        assert_eq!(
            found.has_empty,
            library.query_books(empty).unwrap().total > 0,
            "round {round}: has_empty of {field:?} for {query:?}"
        );
    }
    assert!(nonempty > 60, "too few queries matched books: {nonempty}");
}

#[test]
fn languages_are_named_as_the_app_names_them_and_found_by_name_or_code() {
    let mut f = fixture();
    for (key, code) in [("leviathan", "fra"), ("deep", "deu"), ("long", "cat")] {
        let id = BookId(f.id(key).parse().unwrap());
        f.library
            .update_book(
                id,
                BookUpdate {
                    language_codes: Some(vec![code.into()]),
                    ..BookUpdate::default()
                },
            )
            .unwrap();
    }
    let all = LibraryBookQuery::default();
    // By name; an unknown code is its upper case, as the app shows it.
    let page = f.page(all.clone(), BookListField::Languages, None, None);
    assert_eq!(names(&page.values), ["CAT", "English", "French", "German"]);
    assert_eq!(page.values[2].value, FilterValueId::Text("fra".into()));
    let search = |f: &mut Fixture, text: &str| {
        names(
            &f.page(all.clone(), BookListField::Languages, Some(text), None)
                .values,
        )
    };
    assert_eq!(search(&mut f, "fren"), ["French"]);
    assert_eq!(search(&mut f, "FRA"), ["French"]);
    assert_eq!(search(&mut f, "deu"), ["German"]);
    assert_eq!(search(&mut f, "cat"), ["CAT"]);
    // Starts of names or codes first.
    assert_eq!(search(&mut f, "e"), ["English", "French", "German"]);
    assert!(search(&mut f, "klingon").is_empty());
    let page = f.page(all, BookListField::Languages, None, Some(2));
    assert_eq!(names(&page.values), ["CAT", "English"]);
    assert!(page.more);
}

#[test]
fn the_rust_language_names_match_the_apps() {
    let source = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src/lib/languages.ts"),
    )
    .unwrap();
    let pairs: Vec<(String, String)> = source
        .lines()
        .map(str::trim)
        .filter_map(|line| {
            let rest = line.strip_prefix("[\"")?.strip_suffix("\"],")?;
            let (code, name) = rest.split_once("\", \"")?;
            Some((code.to_string(), name.to_string()))
        })
        .collect();
    let rust: Vec<(String, String)> = citadel_core::languages::LANGUAGES
        .iter()
        .map(|(code, name)| (code.to_string(), name.to_string()))
        .collect();
    assert_eq!(pairs, rust, "src/lib/languages.ts and languages.rs differ");
    assert_eq!(citadel_core::languages::name_for_code(" FRA "), "French");
    assert_eq!(citadel_core::languages::name_for_code("cat"), "CAT");
}

#[test]
fn no_value_is_a_filter_and_the_values_say_when_it_applies() {
    let mut f = fixture();
    let all = LibraryBookQuery::default();
    // Deep Work and The Long Way have no series; no book has a file.
    let series = f.page(all.clone(), BookListField::Series, None, None);
    assert!(series.has_empty);
    assert!(
        f.page(all.clone(), BookListField::Formats, None, None)
            .has_empty
    );
    assert!(
        !f.page(all.clone(), BookListField::Authors, None, None)
            .has_empty
    );
    assert!(
        !f.page(by_author(f.id("corey")), BookListField::Series, None, None)
            .has_empty
    );

    let no_series = LibraryBookQuery {
        empty_fields: vec![BookListField::Series],
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        f.names(no_series.clone(), BookListField::Authors),
        ["Daniel Abraham", "Becky Chambers", "Cal Newport"]
    );
    // All of: only "none" is left to offer.
    let page = f.page(no_series.clone(), BookListField::Series, None, None);
    assert!(page.values.is_empty());
    assert!(page.has_empty);
    // Any of: "none" or a series, and every series stays on offer.
    let expanse = f
        .page(all.clone(), BookListField::Series, Some("expanse"), None)
        .values[0]
        .value
        .clone();
    let FilterValueId::Number(expanse) = expanse else {
        panic!("a series id is a number");
    };
    let either = LibraryBookQuery {
        series_ids: vec![expanse],
        match_any: vec![BookListField::Series],
        ..no_series
    };
    assert_eq!(f.names(either.clone(), BookListField::Authors).len(), 4);
    let page = f.page(either, BookListField::Series, None, None);
    assert_eq!(page.values.len(), 2);
    assert!(page.has_empty);
    // Left out: only books with a series.
    let some_series = LibraryBookQuery {
        excluded_empty_fields: vec![BookListField::Series],
        ..LibraryBookQuery::default()
    };
    assert_eq!(
        f.names(some_series.clone(), BookListField::Authors),
        ["Daniel Abraham", "James S. A. Corey"]
    );
    assert!(
        !f.page(some_series, BookListField::Series, None, None)
            .has_empty
    );
    // The page query and its count agree.
    let page = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_books(LibraryBookQuery {
            empty_fields: vec![BookListField::Tags],
            ..LibraryBookQuery::default()
        })
        .unwrap();
    assert_eq!(page.total, 0);
}

/// A shelf (sf, with Deep Work picked by hand) with filters laid over it.
fn layered(f: &Fixture, layer: LibraryBookFilter) -> LibraryBookQuery {
    LibraryBookQuery {
        tag_ids: vec![f.tag("sf")],
        include_book_ids: vec![f.id("deep")],
        narrow: Some(layer),
        ..LibraryBookQuery::default()
    }
}

fn titles(f: &mut Fixture, query: LibraryBookQuery) -> Vec<String> {
    let mut titles: Vec<String> = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_books(query)
        .unwrap()
        .items
        .into_iter()
        .map(|book| book.title)
        .collect();
    titles.sort();
    titles
}

#[test]
fn a_layer_narrows_a_shelf_and_its_hand_picked_books_alike() {
    let mut f = fixture();
    // A book picked by hand that matches the layer stays.
    let by_newport = layered(
        &f,
        LibraryBookFilter {
            author_ids: vec![f.id("newport")],
            ..LibraryBookFilter::default()
        },
    );
    assert_eq!(titles(&mut f, by_newport), ["Deep Work"]);
    // One that doesn't goes, as the shelf's other books do.
    let space = layered(
        &f,
        LibraryBookFilter {
            tag_ids: vec![f.tag("space")],
            ..LibraryBookFilter::default()
        },
    );
    assert_eq!(titles(&mut f, space.clone()), ["Leviathan Wakes"]);
    // Find text narrows hand-picked books too.
    let find = layered(
        &f,
        LibraryBookFilter {
            text: Some("deep".into()),
            ..LibraryBookFilter::default()
        },
    );
    assert_eq!(titles(&mut f, find), ["Deep Work"]);
    // Without a layer, the hand-picked book shows whatever the rules say.
    let shelf = LibraryBookQuery {
        narrow: None,
        ..layered(&f, LibraryBookFilter::default())
    };
    assert_eq!(
        titles(&mut f, shelf),
        [
            "Caliban's War",
            "Deep Work",
            "Leviathan Wakes",
            "The Long Way"
        ]
    );
}

#[test]
fn a_layers_values_come_from_the_shelf_it_narrows() {
    let mut f = fixture();
    // Any of in the layer widens the layer's own field, not the shelf's:
    // productivity (Deep Work, picked by hand) and the shelf's sf tags are
    // offered, fantasy (off the shelf) is not.
    let layer = LibraryBookFilter {
        tag_ids: vec![f.tag("space")],
        match_any: vec![BookListField::Tags],
        ..LibraryBookFilter::default()
    };
    assert_eq!(
        f.names(layered(&f, layer.clone()), BookListField::Tags),
        ["cozy", "productivity", "sf", "space", "war"]
    );
    // Other fields see the shelf narrowed by the layer.
    assert_eq!(
        f.names(layered(&f, layer.clone()), BookListField::Authors),
        ["James S. A. Corey"]
    );
    assert_eq!(
        f.fields(layered(&f, layer)),
        [
            BookListField::Authors,
            BookListField::Series,
            BookListField::Tags,
            BookListField::Languages
        ]
    );
    // None among the shelf's books narrowed by the layer: Deep Work has no
    // series, and it is the only book the layer keeps.
    let by_newport = layered(
        &f,
        LibraryBookFilter {
            author_ids: vec![f.id("newport")],
            ..LibraryBookFilter::default()
        },
    );
    let series = f.page(by_newport.clone(), BookListField::Series, None, None);
    assert!(series.values.is_empty());
    assert!(series.has_empty);
    let corey = layered(
        &f,
        LibraryBookFilter {
            author_ids: vec![f.id("corey")],
            ..LibraryBookFilter::default()
        },
    );
    assert!(!f.page(corey, BookListField::Series, None, None).has_empty);
}

fn tag_id(f: &mut Fixture, name: &str) -> i32 {
    f.library
        .list_tags()
        .unwrap()
        .into_iter()
        .find(|tag| tag.name == name)
        .expect("tag not found")
        .id
}

fn list_condition(
    list: BookListField,
    operator: ListOperator,
    values: Vec<FilterValueId>,
    none: bool,
) -> FilterItem {
    FilterItem::Condition(FilterCondition::List {
        list,
        operator,
        values,
        none,
    })
}

fn group(match_: FilterMatch, items: Vec<FilterItem>) -> FilterItem {
    FilterItem::Group(FilterGroup { match_, items })
}

fn expression(match_: FilterMatch, items: Vec<FilterItem>) -> Option<FilterExpression> {
    Some(FilterExpression { match_, items })
}

#[test]
fn a_condition_inside_an_any_group_drops_the_group_as_a_whole() {
    let mut f = fixture();
    let sf = FilterValueId::Number(f.tag("sf"));
    let fantasy = FilterValueId::Number(tag_id(&mut f, "fantasy"));
    let newport = f.id("newport");
    let query = LibraryBookQuery {
        rules: expression(
            FilterMatch::All,
            vec![
                group(
                    FilterMatch::Any,
                    vec![
                        list_condition(
                            BookListField::Tags,
                            ListOperator::AnyOf,
                            vec![sf.clone()],
                            false,
                        ),
                        list_condition(
                            BookListField::Tags,
                            ListOperator::AnyOf,
                            vec![fantasy],
                            false,
                        ),
                    ],
                ),
                list_condition(
                    BookListField::Authors,
                    ListOperator::NoneOf,
                    vec![FilterValueId::Text(newport)],
                    false,
                ),
            ],
        ),
        ..LibraryBookQuery::default()
    };
    // The enclosing any group goes as a whole; the author left out stays.
    let page = f.page_at(
        query,
        BookListField::Tags,
        Some(FilterPath {
            item: 0,
            condition: Some(0),
        }),
        None,
        None,
    );
    assert_eq!(
        names(&page.values),
        ["cozy", "fantasy", "sf", "space", "war"]
    );
}

#[test]
fn a_condition_inside_a_top_level_any_drops_the_any() {
    let mut f = fixture();
    let sf = FilterValueId::Number(f.tag("sf"));
    let fantasy = FilterValueId::Number(tag_id(&mut f, "fantasy"));
    let query = LibraryBookQuery {
        rules: expression(
            FilterMatch::Any,
            vec![
                list_condition(BookListField::Tags, ListOperator::AnyOf, vec![sf], false),
                list_condition(
                    BookListField::Tags,
                    ListOperator::AnyOf,
                    vec![fantasy],
                    false,
                ),
            ],
        ),
        ..LibraryBookQuery::default()
    };
    let page = f.page_at(
        query,
        BookListField::Tags,
        Some(FilterPath {
            item: 0,
            condition: None,
        }),
        None,
        None,
    );
    assert_eq!(
        names(&page.values),
        ["cozy", "fantasy", "productivity", "sf", "space", "war"]
    );
}

#[test]
fn a_condition_inside_an_all_group_is_scoped_by_its_operator() {
    let mut f = fixture();
    let sf = FilterValueId::Number(f.tag("sf"));
    let fantasy = FilterValueId::Number(tag_id(&mut f, "fantasy"));
    let any_of = LibraryBookQuery {
        rules: expression(
            FilterMatch::All,
            vec![group(
                FilterMatch::All,
                vec![
                    list_condition(BookListField::Tags, ListOperator::AnyOf, vec![sf], false),
                    list_condition(
                        BookListField::Tags,
                        ListOperator::AnyOf,
                        vec![fantasy],
                        false,
                    ),
                ],
            )],
        ),
        ..LibraryBookQuery::default()
    };
    // All of: an any-of condition drops, leaving the fantasy condition.
    let page = f.page_at(
        any_of,
        BookListField::Tags,
        Some(FilterPath {
            item: 0,
            condition: Some(0),
        }),
        None,
        None,
    );
    assert_eq!(names(&page.values), ["fantasy"]);

    // All of: an all-of condition stays as today, so only values that
    // occur with it are offered.
    let space = FilterValueId::Number(f.tag("space"));
    let corey = FilterValueId::Text(f.id("corey"));
    let all_of = LibraryBookQuery {
        rules: expression(
            FilterMatch::All,
            vec![group(
                FilterMatch::All,
                vec![
                    list_condition(BookListField::Tags, ListOperator::AllOf, vec![space], false),
                    list_condition(
                        BookListField::Authors,
                        ListOperator::AllOf,
                        vec![corey],
                        false,
                    ),
                ],
            )],
        ),
        ..LibraryBookQuery::default()
    };
    let page = f.page_at(
        all_of,
        BookListField::Tags,
        Some(FilterPath {
            item: 0,
            condition: Some(0),
        }),
        None,
        None,
    );
    assert_eq!(names(&page.values), ["sf", "space"]);
}

fn assert_facets_agree(
    library: &mut Library,
    index: &citadel_core::filter_values::FilterIndex,
    query: &BookQuery,
    context: &str,
) {
    let expected = library.query_book_facets(query.clone()).unwrap();
    let actual = index.facets(query);
    assert_eq!(actual, expected, "{context}: {query:?}");
}

#[test]
fn index_facets_match_sql_across_every_filter_shape() {
    let directory = tempfile::tempdir().unwrap();
    let shape = Shape {
        books: 350,
        authors: 50,
        series: 20,
        tags: 36,
        publishers: 10,
    };
    synthetic_library::generate(directory.path(), shape, 11);
    let mut library = Library::open(directory.path()).unwrap();
    let cache = FilterValueCache::new();
    let index = cache.index(&mut library).unwrap();

    let mut queries = vec![
        BookQuery::default(),
        BookQuery {
            tag_ids: vec![1, 2],
            ..BookQuery::default()
        },
        BookQuery {
            tag_ids: vec![1, 2],
            match_any: vec![libcalibre::BookListField::Tags],
            ..BookQuery::default()
        },
        BookQuery {
            author_ids: vec![libcalibre::AuthorId(1)],
            languages: vec!["eng".into()],
            formats: vec!["epub".into()],
            publisher_ids: vec![1],
            excluded_formats: vec!["PDF".into()],
            ..BookQuery::default()
        },
        BookQuery {
            text: Some("the".into()),
            sequence: Some(BookSequence::InSeries),
            read_state: Some(ReadState::Read),
            ..BookQuery::default()
        },
        BookQuery {
            hide_read: true,
            sequence: Some(BookSequence::Standalone),
            excluded_languages: vec!["fra".into()],
            ..BookQuery::default()
        },
        BookQuery {
            empty_fields: vec![libcalibre::BookListField::Publishers],
            ..BookQuery::default()
        },
        BookQuery {
            rules: Some(BookRules::Any(vec![
                BookRules::Query(Box::new(BookQuery {
                    tag_ids: vec![1],
                    ..BookQuery::default()
                })),
                BookRules::Query(Box::new(BookQuery {
                    author_ids: vec![libcalibre::AuthorId(1)],
                    read_state: Some(ReadState::Read),
                    ..BookQuery::default()
                })),
                BookRules::Query(Box::new(BookQuery {
                    sequence: Some(BookSequence::FirstInSeries),
                    ..BookQuery::default()
                })),
            ])),
            ..BookQuery::default()
        },
        BookQuery {
            read_state: Some(ReadState::Read),
            rules: Some(BookRules::All(vec![
                BookRules::Query(Box::new(BookQuery {
                    sequence: Some(BookSequence::InSeries),
                    read_state: Some(ReadState::Read),
                    ..BookQuery::default()
                })),
                BookRules::Query(Box::new(BookQuery {
                    tag_ids: vec![2],
                    ..BookQuery::default()
                })),
            ])),
            ..BookQuery::default()
        },
        BookQuery {
            only_included: true,
            ..BookQuery::default()
        },
        BookQuery {
            only_included: true,
            include_book_ids: vec![BookId(1), BookId(5), BookId(20), BookId(90)],
            exclude_book_ids: vec![BookId(5)],
            ..BookQuery::default()
        },
        BookQuery {
            only_included: true,
            include_book_ids: vec![BookId(2), BookId(8), BookId(17)],
            tag_ids: vec![1],
            match_any: vec![libcalibre::BookListField::Tags],
            narrow: Some(Box::new(BookQuery {
                sequence: Some(BookSequence::InSeries),
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        },
        BookQuery {
            tag_ids: vec![1],
            include_book_ids: vec![BookId(3), BookId(400)],
            exclude_book_ids: vec![BookId(4)],
            ..BookQuery::default()
        },
        BookQuery {
            tag_ids: vec![1],
            include_book_ids: vec![BookId(10)],
            narrow: Some(Box::new(BookQuery {
                text: Some("the".into()),
                read_state: Some(ReadState::Unread),
                sequence: Some(BookSequence::Standalone),
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        },
    ];
    // Generate deterministic random queries too: flat filters, any-of,
    // exclusions, rules, narrowing and manual shelves all together.
    let mut rng = Rng::new(4242);
    for round in 0..120 {
        let mut query = random_narrowed_query(&mut rng, shape, shape.books);
        if rng.chance(30) {
            query.only_included = true;
            query.include_book_ids = (0..1 + rng.below(5))
                .map(|_| BookId(1 + rng.below(shape.books) as i32))
                .collect();
        }
        if round % 17 == 0 {
            queries.push(query);
        } else {
            assert_facets_agree(&mut library, &index, &query, &format!("round {round}"));
        }
    }
    for (at, query) in queries.iter().enumerate() {
        assert_facets_agree(&mut library, &index, query, &format!("query {at}"));
    }
}

#[test]
fn index_facets_match_sql_without_a_read_column() {
    let mut f = fixture();
    let index = f.cache.index(&mut f.library).unwrap();
    for query in [
        BookQuery::default(),
        BookQuery {
            read_state: Some(ReadState::Read),
            ..BookQuery::default()
        },
        BookQuery {
            read_state: Some(ReadState::Unread),
            ..BookQuery::default()
        },
        BookQuery {
            hide_read: true,
            tag_ids: vec![f.tag("sf")],
            ..BookQuery::default()
        },
        BookQuery {
            tag_ids: vec![f.tag("sf")],
            narrow: Some(Box::new(BookQuery {
                read_state: Some(ReadState::Read),
                ..BookQuery::default()
            })),
            ..BookQuery::default()
        },
    ] {
        assert_facets_agree(&mut f.library, &index, &query, "no read column");
    }
}

#[test]
fn fields_with_values_reuses_text_matches_and_agrees_with_sql() {
    let mut f = fixture();
    let index = f.cache.index(&mut f.library).unwrap();
    for text in ["sf", "Corey", "expanse", "Deep", "no such text"] {
        let calibre = BookQuery {
            text: Some(text.into()),
            ..BookQuery::default()
        };
        let expected: Vec<libcalibre::BookListField> = citadel_core::filter_values::VALUE_FIELDS
            .into_iter()
            .filter(|&field| {
                !f.library
                    .query_field_values(
                        &citadel_core::filter_values::scope_for(&calibre, field),
                        field,
                        None,
                        Some(1),
                    )
                    .unwrap()
                    .is_empty()
            })
            .collect();
        assert_eq!(
            index.fields_with_values(&calibre),
            Some(expected),
            "text {text:?}"
        );
    }
}

#[test]
fn shared_index_snapshots_stay_unchanged_across_a_delta() {
    let mut f = fixture();
    let before = f.cache.index(&mut f.library).unwrap();
    let id = BookId(f.id("leviathan").parse().unwrap());
    f.library
        .update_book(
            id,
            BookUpdate {
                tags: Some(vec!["patched".into()]),
                ..BookUpdate::default()
            },
        )
        .unwrap();
    let patched = f.cache.index(&mut f.library).unwrap();
    assert_eq!(f.cache.refreshes().deltas, 1);
    assert!(!std::sync::Arc::ptr_eq(&before, &patched));
    let tags = patched
        .values(
            &BookQuery::default(),
            libcalibre::BookListField::Tags,
            Some("patched"),
            None,
        )
        .unwrap();
    assert_eq!(tags.values.len(), 1);
    assert_eq!(patched.facets(&BookQuery::default()).total, 5);
    let old_tags = before
        .values(
            &BookQuery::default(),
            libcalibre::BookListField::Tags,
            Some("patched"),
            None,
        )
        .unwrap();
    assert!(old_tags.values.is_empty());
}

#[test]
fn library_service_facets_route_through_the_filter_cache() {
    let mut f = fixture();
    let query = LibraryBookQuery::default();
    let before = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_book_facets(&f.cache, query.clone())
        .unwrap();
    assert_eq!(before.total, 5);
    assert_eq!(f.cache.refreshes().builds, 1);
    assert_eq!(f.cache.refreshes().deltas, 0);

    let id = BookId(f.id("leviathan").parse().unwrap());
    f.library
        .update_book(
            id,
            BookUpdate {
                tags: Some(vec!["edited".into()]),
                ..BookUpdate::default()
            },
        )
        .unwrap();
    let after = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_book_facets(&f.cache, query)
        .unwrap();
    assert_eq!(f.cache.refreshes().builds, 1);
    assert_eq!(f.cache.refreshes().deltas, 1);
    assert!(after
        .tags
        .iter()
        .any(|tag| tag.name == "edited" && tag.count == 1));
    assert_eq!(
        after
            .tags
            .iter()
            .find(|tag| tag.name == "sf")
            .map(|tag| tag.count),
        Some(2)
    );
}

impl Fixture {
    fn view(
        &mut self,
        pages: &BookPageCache,
        query: LibraryBookQuery,
        base_query: Option<LibraryBookFilter>,
        cursor: Option<String>,
        include: Vec<BookViewInclude>,
    ) -> citadel_core::contracts::BookViewResponse {
        LibraryService::new(&mut self.library, &AssetUrlBuilder)
            .query_book_view(
                &self.cache,
                pages,
                BookViewQuery {
                    query,
                    base_query,
                    cursor,
                    include,
                },
            )
            .unwrap()
    }
}

#[test]
fn cursor_scroll_omits_facets() {
    let mut f = fixture();
    let pages = BookPageCache::new();
    let query = LibraryBookQuery {
        sort: BookSortOrder::TitleAsc,
        limit: Some(2),
        offset: 0,
        ..LibraryBookQuery::default()
    };
    let first = f.view(
        &pages,
        query.clone(),
        None,
        None,
        vec![BookViewInclude::Facets, BookViewInclude::FilterFields],
    );
    assert_eq!(
        first
            .items
            .iter()
            .map(|book| book.title.as_str())
            .collect::<Vec<_>>(),
        ["Caliban's War", "Deep Work"]
    );
    assert_eq!(first.total, 5);
    let next = first.next_cursor.expect("page 0 has another page");
    let facets = first.facets.expect("facets requested");
    assert_eq!(facets.total, 5);
    assert!(first.filter_fields.is_some());
    assert!(first.base_total.is_none());
    assert!(first.base_facets.is_none());

    let second = f.view(&pages, query.clone(), None, Some(next.clone()), Vec::new());
    assert_eq!(
        second
            .items
            .iter()
            .map(|book| book.title.as_str())
            .collect::<Vec<_>>(),
        ["The Dragon's Path", "Leviathan Wakes"]
    );
    assert!(second.facets.is_none());
    assert!(second.filter_fields.is_none());
    assert!(second.base_total.is_none());
    assert!(second.base_facets.is_none());
    assert_eq!(second.total, 5);
    let last_cursor = second.next_cursor.expect("page 1 has a last page");
    let third = f.view(&pages, query.clone(), None, Some(last_cursor), Vec::new());
    assert_eq!(
        third
            .items
            .iter()
            .map(|book| book.title.as_str())
            .collect::<Vec<_>>(),
        ["The Long Way"]
    );
    assert!(third.next_cursor.is_none());

    // Offset still works for random jumps without a cursor.
    let jumped = f.view(
        &pages,
        LibraryBookQuery {
            offset: 2,
            ..query.clone()
        },
        None,
        None,
        Vec::new(),
    );
    assert_eq!(
        jumped
            .items
            .iter()
            .map(|book| book.title.as_str())
            .collect::<Vec<_>>(),
        ["The Dragon's Path", "Leviathan Wakes"]
    );

    // A cursor from another filter or sort is rejected with the shared 400
    // error before any page is returned.
    let wrong_filter = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_book_view(
            &f.cache,
            &pages,
            BookViewQuery {
                query: LibraryBookQuery {
                    text: Some("Leviathan".into()),
                    ..query.clone()
                },
                base_query: None,
                cursor: Some(next.clone()),
                include: Vec::new(),
            },
        )
        .err()
        .unwrap();
    assert_eq!(wrong_filter.code, LibraryErrorCode::InvalidArgument);
    assert_eq!(wrong_filter.message, "Cursor does not match query");
    let wrong_sort = LibraryService::new(&mut f.library, &AssetUrlBuilder)
        .query_book_view(
            &f.cache,
            &pages,
            BookViewQuery {
                query: LibraryBookQuery {
                    sort: BookSortOrder::AuthorAsc,
                    ..query
                },
                base_query: None,
                cursor: Some(next),
                include: Vec::new(),
            },
        )
        .err()
        .unwrap();
    assert_eq!(wrong_sort.code, LibraryErrorCode::InvalidArgument);
    assert_eq!(wrong_sort.message, "Cursor does not match query");
}

#[test]
fn shelf_view_batched_response() {
    let mut f = fixture();
    let pages = BookPageCache::new();
    let sf = f.tag("sf");
    let base = LibraryBookFilter {
        tag_ids: vec![sf],
        ..LibraryBookFilter::default()
    };
    let query = LibraryBookQuery {
        tag_ids: vec![sf],
        narrow: Some(LibraryBookFilter {
            text: Some("Caliban".into()),
            ..LibraryBookFilter::default()
        }),
        sort: BookSortOrder::TitleAsc,
        limit: Some(10),
        offset: 0,
        ..LibraryBookQuery::default()
    };
    let view = f.view(
        &pages,
        query,
        Some(base),
        None,
        vec![
            BookViewInclude::Facets,
            BookViewInclude::BaseTotal,
            BookViewInclude::BaseFacets,
            BookViewInclude::FilterFields,
        ],
    );
    assert_eq!(
        view.items
            .iter()
            .map(|book| book.title.as_str())
            .collect::<Vec<_>>(),
        ["Caliban's War"]
    );
    assert_eq!(view.total, 1);
    assert_eq!(
        (
            view.base_total,
            view.facets.unwrap().total,
            view.base_facets.unwrap().total
        ),
        (Some(3), 1, 3)
    );
    assert!(view.filter_fields.is_some());
    assert!(view.next_cursor.is_none());
    // The baseline is independent of the narrowed query.
    let authors = f.view(
        &pages,
        LibraryBookQuery {
            tag_ids: vec![sf],
            limit: Some(10),
            ..LibraryBookQuery::default()
        },
        Some(LibraryBookFilter {
            tag_ids: vec![sf],
            ..LibraryBookFilter::default()
        }),
        None,
        vec![BookViewInclude::BaseTotal],
    );
    assert_eq!(authors.total, 3);
    assert_eq!(authors.base_total, Some(3));
    assert!(authors.facets.is_none());
    assert!(authors.base_facets.is_none());
}

#[test]
fn subject_view_returns_subjects() {
    let mut f = fixture();
    let mut service = LibraryService::new(&mut f.library, &AssetUrlBuilder);
    let authors = service
        .query_subject_view(SubjectViewQuery {
            kind: Some(SubjectViewKind::Authors),
            ..SubjectViewQuery::default()
        })
        .unwrap();
    let corey = authors
        .authors
        .iter()
        .find(|author| author.name == "James S. A. Corey")
        .expect("author listed");
    assert_eq!(corey.book_count, 2);
    assert!(authors.series.is_empty() && authors.tags.is_empty() && authors.publishers.is_empty());

    let series = service
        .query_subject_view(SubjectViewQuery {
            kind: Some(SubjectViewKind::Series),
            ..SubjectViewQuery::default()
        })
        .unwrap();
    let expanse = series
        .series
        .iter()
        .find(|series| series.name == "The Expanse")
        .expect("series listed");
    assert_eq!(expanse.book_count, 2);
    let tags = service
        .query_subject_view(SubjectViewQuery {
            kind: Some(SubjectViewKind::Tags),
            search: Some("SF".into()),
            ..SubjectViewQuery::default()
        })
        .unwrap();
    assert_eq!(
        tags.tags
            .iter()
            .map(|tag| (tag.name.as_str(), tag.book_count))
            .collect::<Vec<_>>(),
        [("sf", 3)]
    );
    let publishers = service
        .query_subject_view(SubjectViewQuery {
            kind: Some(SubjectViewKind::Publishers),
            ..SubjectViewQuery::default()
        })
        .unwrap();
    assert!(publishers.authors.is_empty() && publishers.publishers.is_empty());

    // Omitting kind batches all four lists in one response.
    let all = service
        .query_subject_view(SubjectViewQuery::default())
        .unwrap();
    assert!(!all.authors.is_empty() && !all.series.is_empty() && !all.tags.is_empty());
    let limited = service
        .query_subject_view(SubjectViewQuery {
            kind: None,
            limit: Some(1),
            ..SubjectViewQuery::default()
        })
        .unwrap();
    assert_eq!(limited.series.len(), 1);
    assert_eq!(limited.authors.len(), 1);
    assert_eq!(limited.tags.len(), 1);
}
