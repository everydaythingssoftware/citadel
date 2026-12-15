//! The Filter menu's index kept current by deltas: after every kind of
//! write through the open library it answers exactly as a freshly built
//! index and libcalibre's SQL do, and only writes it can't account for
//! rebuild it.

mod support;

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use citadel_core::filter_values::{scope_for, FilterIndex, FilterValueCache, VALUE_FIELDS};
use libcalibre::{
    AuthorId, AuthorUpdate, BookAdd, BookId, BookListField, BookQuery, BookRules, BookSequence,
    BookUpdate, Library, ReadState,
};
use support::synthetic_library::Rng;

const AUTHORS: [&str; 12] = [
    "Ursula K. Le Guin",
    "Octavia E. Butler",
    "Iain M. Banks",
    "Ann Leckie",
    "Ted Chiang",
    "N. K. Jemisin",
    "Becky Chambers",
    "Martha Wells",
    "Liu Cixin",
    "Arkady Martine",
    "Émile Zola",
    "Лев Толстой",
];
const TAGS: [&str; 10] = [
    "sf",
    "fantasy",
    "classic",
    "space",
    "cozy",
    "war",
    "AI",
    "Фэнтези",
    "mystery",
    "short",
];
const SERIES: [&str; 6] = [
    "Earthsea",
    "Xenogenesis",
    "Culture",
    "Imperial Radch",
    "Murderbot",
    "Teixcalaan",
];
const PUBLISHERS: [&str; 4] = ["Orbit", "Tor", "Gollancz", "Ace"];
const LANGUAGES: [&str; 5] = ["eng", "fra", "deu", "rus", "cat"];
const FORMATS: [&str; 4] = ["epub", "pdf", "mobi", "azw3"];
const WORDS: [&str; 10] = [
    "the",
    "night",
    "lantern",
    "iron",
    "river",
    "glass",
    "ancillary",
    "left",
    "hand",
    "dark",
];

struct World {
    _directory: tempfile::TempDir,
    files: PathBuf,
    library: Library,
    rng: Rng,
    made: usize,
}

fn pick<'a>(rng: &mut Rng, list: &[&'a str]) -> &'a str {
    list[rng.below(list.len())]
}

impl World {
    fn new(books: usize, seed: u64) -> Self {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().join("library");
        let files = directory.path().join("files");
        std::fs::create_dir_all(&files).unwrap();
        let library = Library::create_library_at(&root).unwrap();
        let mut world = Self {
            _directory: directory,
            files,
            library,
            rng: Rng::new(seed),
            made: 0,
        };
        for _ in 0..books {
            world.add_book();
        }
        world
    }

    /// A small file of `format`, new each time.
    fn file(&mut self, format: &str) -> PathBuf {
        self.made += 1;
        let path = self.files.join(format!("file-{}.{format}", self.made));
        std::fs::write(&path, vec![b'x'; 16]).unwrap();
        path
    }

    fn title(&mut self) -> String {
        let words = 1 + self.rng.below(3);
        (0..words)
            .map(|_| pick(&mut self.rng, &WORDS))
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// A name from `list`, or now and then one the library hasn't seen.
    fn name(&mut self, list: &[&str]) -> String {
        if self.rng.chance(15) {
            self.made += 1;
            format!("{} {}", pick(&mut self.rng, list), self.made)
        } else {
            pick(&mut self.rng, list).to_string()
        }
    }

    fn add_book(&mut self) -> BookId {
        let authors = (0..1 + self.rng.below(2))
            .map(|_| self.name(&AUTHORS))
            .collect();
        let tags = (0..self.rng.below(4)).map(|_| self.name(&TAGS)).collect();
        let series = self.rng.chance(50).then(|| self.name(&SERIES));
        let publisher = self.rng.chance(70).then(|| self.name(&PUBLISHERS));
        let language = self
            .rng
            .chance(85)
            .then(|| pick(&mut self.rng, &LANGUAGES).to_string());
        let first = self.rng.below(3);
        let files = (0..self.rng.below(3))
            .map(|at| self.file(FORMATS[(first + at) % 3]))
            .collect();
        let title = self.title();
        let series_index = Some(1.0 + self.rng.below(3) as f32);
        self.library
            .add_book(BookAdd {
                title,
                author_names: authors,
                tags: Some(tags),
                series,
                series_index,
                publisher,
                publication_date: None,
                rating: None,
                description: None,
                identifiers: HashMap::new(),
                language,
                file_paths: files,
            })
            .unwrap()
            .id
    }

    fn book_ids(&mut self) -> Vec<BookId> {
        let mut ids: Vec<BookId> = self
            .library
            .query_books(BookQuery::default())
            .unwrap()
            .items
            .iter()
            .map(|book| book.id)
            .collect();
        ids.sort_by_key(|id| id.as_i32());
        ids
    }

    fn some_book(&mut self) -> Option<BookId> {
        let ids = self.book_ids();
        (!ids.is_empty()).then(|| ids[self.rng.below(ids.len())])
    }

    fn random_update(&mut self) -> BookUpdate {
        let mut update = BookUpdate::default();
        match self.rng.below(8) {
            0 => update.title = Some(self.title()),
            1 => update.author_names = Some(vec![self.name(&AUTHORS)]),
            2 => update.tags = Some((0..self.rng.below(4)).map(|_| self.name(&TAGS)).collect()),
            3 => {
                update.series = Some(if self.rng.chance(30) {
                    String::new()
                } else {
                    self.name(&SERIES)
                })
            }
            4 => update.series_index = Some(1.0 + self.rng.below(2) as f32),
            5 => {
                update.publisher = Some(if self.rng.chance(30) {
                    String::new()
                } else {
                    self.name(&PUBLISHERS)
                })
            }
            6 => {
                update.language_codes = Some(if self.rng.chance(25) {
                    Vec::new()
                } else {
                    vec![pick(&mut self.rng, &LANGUAGES).to_string()]
                })
            }
            _ => update.is_read = Some(self.rng.chance(50)),
        }
        update
    }

    /// One write of a random kind, as the app makes them. Returns its name.
    fn random_write(&mut self) -> &'static str {
        match self.rng.below(10) {
            0 => {
                self.add_book();
                "add a book"
            }
            1 => {
                let Some(id) = self.some_book() else {
                    return "nothing";
                };
                self.library.delete_books(&[id]).unwrap();
                "delete a book"
            }
            2 => {
                let Some(id) = self.some_book() else {
                    return "nothing";
                };
                let format = pick(&mut self.rng, &FORMATS);
                let file = self.file(format);
                self.library.add_book_files(id, vec![file]).unwrap();
                "add a format"
            }
            3 => {
                let Some(id) = self.some_book() else {
                    return "nothing";
                };
                let read = self.rng.chance(50);
                self.library.set_book_read_state(id, read).unwrap();
                "mark read or unread"
            }
            4 => {
                let authors = self.library.authors().unwrap();
                let author = &authors[self.rng.below(authors.len())];
                self.made += 1;
                let name = format!("{} {}", pick(&mut self.rng, &AUTHORS), self.made);
                let sort = if self.rng.chance(50) {
                    format!("{} sorted", pick(&mut self.rng, &WORDS))
                } else {
                    name.clone()
                };
                self.library
                    .update_author(
                        author.id,
                        AuthorUpdate {
                            name: Some(name),
                            sort: Some(sort),
                            link: None,
                        },
                    )
                    .unwrap();
                "rename an author"
            }
            5 => {
                // A bulk edit: one change to many books.
                let ids = self.book_ids();
                let update = self.random_update();
                for id in ids.iter().filter(|_| self.rng.chance(30)) {
                    self.library.update_book(*id, update.clone()).unwrap();
                }
                "bulk edit"
            }
            6 => {
                let unused: Vec<AuthorId> = {
                    let counts = self.library.author_book_counts().unwrap();
                    self.library
                        .authors()
                        .unwrap()
                        .into_iter()
                        .filter(|author| counts.get(&author.id).copied().unwrap_or(0) == 0)
                        .map(|author| author.id)
                        .collect()
                };
                match unused.first() {
                    Some(&id) => {
                        self.library.remove_author(id).unwrap();
                        "remove an author"
                    }
                    None => {
                        self.library
                            .add_author(libcalibre::AuthorAdd {
                                name: format!("Nobody {}", self.made),
                                sort: None,
                                link: None,
                            })
                            .unwrap();
                        self.made += 1;
                        "add an author with no books"
                    }
                }
            }
            _ => {
                let Some(id) = self.some_book() else {
                    return "nothing";
                };
                let update = self.random_update();
                self.library.update_book(id, update).unwrap();
                "edit a book"
            }
        }
    }

    fn random_query(&mut self) -> BookQuery {
        let mut query = self.random_base_query();
        if self.rng.chance(60) {
            query.rules = Some(self.random_rules(2));
        }
        query
    }

    fn random_leaf(&mut self) -> BookRules {
        BookRules::Query(Box::new(self.random_base_query()))
    }

    fn random_group(&mut self, depth: usize) -> BookRules {
        let count = self.rng.below(4);
        let mut children = Vec::with_capacity(count);
        for _ in 0..count {
            if depth > 0 && self.rng.chance(25) {
                children.push(self.random_group(depth - 1));
            } else {
                children.push(self.random_leaf());
            }
        }
        if self.rng.chance(50) {
            BookRules::All(children)
        } else {
            BookRules::Any(children)
        }
    }

    fn random_rules(&mut self, depth: usize) -> BookRules {
        if self.rng.below(5) == 0 {
            self.random_leaf()
        } else {
            self.random_group(depth)
        }
    }

    fn random_base_query(&mut self) -> BookQuery {
        let rng = &mut self.rng;
        let mut query = BookQuery::default();
        let ids = |rng: &mut Rng, max: i32| -> Vec<i32> {
            (0..[0, 0, 0, 1, 1, 2][rng.below(6)])
                .map(|_| 1 + rng.below(max as usize) as i32)
                .collect()
        };
        query.author_ids = ids(rng, 30).into_iter().map(AuthorId).collect();
        query.excluded_author_ids = ids(rng, 30).into_iter().map(AuthorId).collect();
        query.series_ids = ids(rng, 12);
        query.excluded_series_ids = ids(rng, 12);
        query.tag_ids = ids(rng, 20);
        query.excluded_tag_ids = ids(rng, 20);
        query.publisher_ids = ids(rng, 8);
        query.excluded_publisher_ids = ids(rng, 8);
        let codes = |rng: &mut Rng, list: &[&str]| -> Vec<String> {
            (0..[0, 0, 0, 0, 1, 2][rng.below(6)])
                .map(|_| list[rng.below(list.len())].to_string())
                .collect()
        };
        query.languages = codes(rng, &LANGUAGES);
        query.excluded_languages = codes(rng, &LANGUAGES);
        query.formats = codes(rng, &["EPUB", "pdf", "MOBI", "AZW3"]);
        query.excluded_formats = codes(rng, &["EPUB", "pdf", "MOBI", "AZW3"]);
        for field in VALUE_FIELDS {
            if rng.chance(40) {
                query.match_any.push(field);
            }
            if rng.chance(8) {
                query.empty_fields.push(field);
            }
            if rng.chance(8) {
                query.excluded_empty_fields.push(field);
            }
        }
        if rng.chance(20) {
            query.text =
                Some(["the", "e", "iron", "Толст", "zola", "Culture"][rng.below(6)].into());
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
        if rng.chance(15) {
            query.include_book_ids = (0..2).map(|_| BookId(1 + rng.below(80) as i32)).collect();
        }
        if rng.chance(15) {
            query.exclude_book_ids = (0..2).map(|_| BookId(1 + rng.below(80) as i32)).collect();
        }
        query
    }
}

/// Whether a book in `field`'s scope has no value in it, from two SQL
/// queries: the books in scope, and the books with no value.
fn has_empty_in_sql(library: &mut Library, query: &BookQuery, field: BookListField) -> bool {
    let ids = |library: &mut Library, query: BookQuery| -> Vec<i32> {
        library
            .query_books(query)
            .unwrap()
            .items
            .iter()
            .map(|book| book.id.as_i32())
            .collect()
    };
    let in_scope = ids(library, scope_for(query, field));
    let empty = ids(
        library,
        BookQuery {
            empty_fields: vec![field],
            ..BookQuery::default()
        },
    );
    in_scope.iter().any(|id| empty.contains(id))
}

/// `patched` answers `query` as `fresh` and the SQL do.
fn check_agrees(
    library: &mut Library,
    patched: &FilterIndex,
    fresh: &FilterIndex,
    query: &BookQuery,
    rng: &mut Rng,
    context: &str,
) {
    let mut expected: Vec<i32> = library
        .query_books(query.clone())
        .unwrap()
        .items
        .iter()
        .map(|book| book.id.as_i32())
        .collect();
    expected.sort_unstable();
    let ids = |index: &FilterIndex| -> Vec<i32> {
        index
            .book_ids(&index.matching(query).unwrap())
            .iter()
            .map(|id| id.as_i32())
            .collect()
    };
    assert_eq!(ids(patched), expected, "{context}: books of {query:?}");
    assert_eq!(
        ids(fresh),
        expected,
        "{context}: books (fresh) of {query:?}"
    );
    assert_eq!(
        patched.fields_with_values(query),
        fresh.fields_with_values(query),
        "{context}: fields of {query:?}"
    );
    for field in VALUE_FIELDS {
        let search = ["", "", "e", "the", "Orb", "pdf", "le", "фэн"][rng.below(8)];
        let search = (!search.is_empty()).then_some(search);
        let limit = [None, None, Some(1), Some(3)][rng.below(4)];
        let sql = library
            .query_field_values(&scope_for(query, field), field, search, limit)
            .unwrap();
        let page = patched.values(query, field, search, limit).unwrap();
        assert_eq!(
            page.values, sql,
            "{context}: {field:?} {search:?} {limit:?} of {query:?}"
        );
        assert_eq!(
            fresh.values(query, field, search, limit).unwrap(),
            page,
            "{context}: {field:?} (fresh) of {query:?}"
        );
        assert_eq!(
            page.has_empty,
            has_empty_in_sql(library, query, field),
            "{context}: {field:?} has_empty of {query:?}"
        );
    }
}

fn run_random_edits(books: usize, rounds: usize, seed: u64) {
    let mut world = World::new(books, seed);
    // The read column exists before the first build, as in a library
    // Citadel has opened before.
    let first = world.book_ids()[0];
    world.library.set_book_read_state(first, true).unwrap();
    let cache = FilterValueCache::new();
    cache.index(&mut world.library).unwrap();
    let mut kinds: HashMap<&str, usize> = HashMap::new();
    for round in 0..rounds {
        let mut done = Vec::new();
        for _ in 0..1 + world.rng.below(3) {
            done.push(world.random_write());
        }
        for kind in &done {
            *kinds.entry(kind).or_default() += 1;
        }
        let patched = cache.index(&mut world.library).unwrap();
        let fresh = FilterValueCache::new().index(&mut world.library).unwrap();
        assert_eq!(patched.book_count(), fresh.book_count(), "round {round}");
        let mut rng = Rng::new(seed * 1000 + round as u64);
        for _ in 0..12 {
            let query = world.random_query();
            check_agrees(
                &mut world.library,
                &patched,
                &fresh,
                &query,
                &mut rng,
                &format!("round {round} after {done:?}"),
            );
        }
    }
    let refreshes = cache.refreshes();
    // The first build, and none after: every write here is the handle's own.
    assert_eq!(refreshes.builds, 1, "{refreshes:?} {kinds:?}");
    assert_eq!(refreshes.deltas as usize, rounds, "{kinds:?}");
    for kind in [
        "add a book",
        "delete a book",
        "add a format",
        "mark read or unread",
        "rename an author",
        "bulk edit",
        "edit a book",
    ] {
        assert!(kinds.contains_key(kind), "never ran {kind}: {kinds:?}");
    }
}

#[test]
fn random_edits_keep_the_patched_index_equal_to_a_rebuilt_one() {
    run_random_edits(60, 70, 3);
}

#[test]
fn random_edits_on_a_larger_library_take_deltas_too() {
    run_random_edits(150, 25, 17);
}

fn write_with_another_connection(path: &Path) {
    let mut other = Library::open(path).unwrap();
    let id = other
        .query_books(BookQuery::default())
        .unwrap()
        .items
        .first()
        .unwrap()
        .id;
    other
        .update_book(
            id,
            BookUpdate {
                tags: Some(vec!["from calibre".into()]),
                ..BookUpdate::default()
            },
        )
        .unwrap();
}

#[test]
fn only_writes_the_journal_cannot_account_for_rebuild() {
    let mut world = World::new(20, 5);
    let cache = FilterValueCache::new();
    let id = world.book_ids()[0];
    world.library.set_book_read_state(id, true).unwrap();
    cache.index(&mut world.library).unwrap();
    assert_eq!(cache.refreshes().builds, 1);

    // Nothing changed: the same index.
    let before = cache.index(&mut world.library).unwrap();
    let again = cache.index(&mut world.library).unwrap();
    assert!(std::sync::Arc::ptr_eq(&before, &again));
    assert_eq!(cache.refreshes().deltas, 0);

    // A write of this handle: a delta.
    world
        .library
        .update_book(
            id,
            BookUpdate {
                tags: Some(vec!["patched".into()]),
                ..BookUpdate::default()
            },
        )
        .unwrap();
    let patched = cache.index(&mut world.library).unwrap();
    assert_eq!(
        cache.refreshes(),
        citadel_core::filter_values::Refreshes {
            builds: 1,
            deltas: 1
        }
    );
    let tags = patched
        .values(
            &BookQuery::default(),
            BookListField::Tags,
            Some("patched"),
            None,
        )
        .unwrap();
    assert_eq!(tags.values.len(), 1);
    drop(patched);
    drop(before);
    drop(again);

    // Another connection's commit: a rebuild, with its change seen.
    let path = PathBuf::from(world.library.library_path());
    write_with_another_connection(&path);
    let rebuilt = cache.index(&mut world.library).unwrap();
    assert_eq!(cache.refreshes().builds, 2);
    assert_eq!(
        rebuilt
            .values(
                &BookQuery::default(),
                BookListField::Tags,
                Some("from calibre"),
                None
            )
            .unwrap()
            .values
            .len(),
        1
    );

    // Own writes and another connection's together: a rebuild.
    world.add_book();
    write_with_another_connection(&path);
    cache.index(&mut world.library).unwrap();
    assert_eq!(cache.refreshes().builds, 3);

    // A schema change of this handle (a new custom column): a rebuild.
    world
        .library
        .create_custom_column(libcalibre::CustomColumnSpec {
            label: "shelf".into(),
            name: "Shelf".into(),
            kind: libcalibre::CustomColumnKind::Text,
            is_multiple: false,
            enum_values: vec![],
            display: None,
        })
        .unwrap();
    cache.index(&mut world.library).unwrap();
    assert_eq!(cache.refreshes().builds, 4);

    // A second cache on the same handle doesn't take the first one's
    // changes from it.
    let other = FilterValueCache::new();
    other.index(&mut world.library).unwrap();
    world.add_book();
    other.index(&mut world.library).unwrap();
    let index = cache.index(&mut world.library).unwrap();
    assert_eq!(cache.refreshes().deltas, 2);
    assert_eq!(index.book_count(), 22);
}

#[test]
fn a_read_only_library_rebuilds_on_any_change() {
    let world = World::new(5, 9);
    let path = PathBuf::from(world.library.library_path());
    drop(world.library);
    let mut library = Library::open_read_only(&path).unwrap();
    let cache = FilterValueCache::new();
    assert_eq!(cache.index(&mut library).unwrap().book_count(), 5);
    write_with_another_connection(&path);
    cache.index(&mut library).unwrap();
    assert_eq!(cache.refreshes().builds, 2);
}
