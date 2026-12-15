//! Calibre-shaped libraries of any size, generated straight into
//! `metadata.db`, for the filter value tests and the timing harness.

use std::path::{Path, PathBuf};

use diesel::connection::SimpleConnection;
use diesel::RunQueryDsl;
use libcalibre::{BookId, Library};

/// A small deterministic generator, so a seed always builds one library.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }

    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    /// `0..n`.
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    /// `0..n`, small values far likelier: about Zipf-shaped.
    pub fn skewed(&mut self, n: usize) -> usize {
        let unit = (self.next() >> 11) as f64 / (1u64 << 53) as f64;
        ((n as f64).powf(unit) - 1.0) as usize % n
    }

    pub fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }
}

/// How many of each thing a generated library holds.
#[derive(Clone, Copy, Debug)]
pub struct Shape {
    pub books: usize,
    pub authors: usize,
    pub series: usize,
    pub tags: usize,
    pub publishers: usize,
}

impl Shape {
    /// The proportions of a large real library: 100k books by 30k authors,
    /// 8k series, 2k tags (3–6 a book), 3k publishers, 10 languages and
    /// 3 formats.
    pub fn calibre(books: usize) -> Self {
        let scale = |at_100k: usize| (at_100k * books / 100_000).max(4);
        Self {
            books,
            authors: scale(30_000),
            series: scale(8_000),
            tags: scale(2_000).min(2_000),
            publishers: scale(3_000),
        }
    }
}

pub const LANGUAGES: [&str; 10] = [
    "eng", "fra", "deu", "spa", "ita", "por", "rus", "jpn", "nld", "swe",
];
pub const FORMATS: [&str; 3] = ["EPUB", "PDF", "MOBI"];
/// The author with exactly ten books: a narrow page.
pub const TEN_BOOK_AUTHOR: &str = "James S. A. Corey";
/// The tag on one book in twenty.
pub const BROAD_TAG: &str = "Fantasy";
/// A word in about one title in a hundred.
pub const RARE_WORD: &str = "lantern";

const WORDS: [&str; 64] = [
    "the", "of", "night", "river", "stone", "dark", "city", "house", "garden", "storm", "winter",
    "summer", "empire", "shadow", "light", "fire", "water", "king", "queen", "war", "peace",
    "song", "sea", "star", "glass", "iron", "silver", "gold", "road", "dream", "memory", "time",
    "machine", "ghost", "forest", "island", "mountain", "secret", "letter", "blood", "bone",
    "wind", "moon", "sun", "door", "key", "map", "book", "tower", "bridge", "harbor", "orchard",
    "wolf", "raven", "crown", "sword", "mirror", "clock", "train", "ship", "garden", "field",
    "valley", "edge",
];

fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

fn insert_rows(conn: &mut diesel::SqliteConnection, head: &str, rows: &[String]) {
    for chunk in rows.chunks(500) {
        diesel::sql_query(format!("{head} VALUES {}", chunk.join(",")))
            .execute(conn)
            .unwrap_or_else(|error| panic!("{head}: {error}"));
    }
}

/// Creates a library of `shape` at `root`, deterministic for `seed`. Every
/// book has 1–3 authors, 3–6 tags, a language, mostly a publisher, often a
/// series and 0–2 files; about a third are read.
pub fn generate(root: &Path, shape: Shape, seed: u64) {
    Library::create_library_at(root).unwrap();
    let mut rng = Rng::new(seed);
    let mut conn = libcalibre::__internals::establish_connection(root.join("metadata.db")).unwrap();
    conn.batch_execute("BEGIN").unwrap();

    let authors: Vec<String> = (1..=shape.authors)
        .map(|id| {
            let (name, sort) = if id == 1 {
                (
                    TEN_BOOK_AUTHOR.to_string(),
                    "Corey, James S. A.".to_string(),
                )
            } else {
                let last = format!("{}{}", WORDS[id % WORDS.len()], id / WORDS.len());
                (format!("Writer{id} {last}"), format!("{last}, Writer{id}"))
            };
            format!("({id}, {}, {})", quote(&name), quote(&sort))
        })
        .collect();
    insert_rows(&mut conn, "INSERT INTO authors (id, name, sort)", &authors);
    let series: Vec<String> = (1..=shape.series)
        .map(|id| {
            let name = format!("The {} Cycle {id}", WORDS[id % WORDS.len()]);
            format!("({id}, {}, {})", quote(&name), quote(&name))
        })
        .collect();
    insert_rows(&mut conn, "INSERT INTO series (id, name, sort)", &series);
    let tags: Vec<String> = (1..=shape.tags)
        .map(|id| {
            let name = if id == 1 {
                BROAD_TAG.to_string()
            } else {
                format!("{} {id}", WORDS[(id * 7) % WORDS.len()])
            };
            format!("({id}, {})", quote(&name))
        })
        .collect();
    insert_rows(&mut conn, "INSERT INTO tags (id, name)", &tags);
    let publishers: Vec<String> = (1..=shape.publishers)
        .map(|id| {
            let name = format!("{} Press {id}", WORDS[(id * 3) % WORDS.len()]);
            format!("({id}, {}, {})", quote(&name), quote(&name))
        })
        .collect();
    insert_rows(
        &mut conn,
        "INSERT INTO publishers (id, name, sort)",
        &publishers,
    );
    let languages: Vec<String> = LANGUAGES
        .iter()
        .enumerate()
        .map(|(at, code)| format!("({}, {})", at + 1, quote(code)))
        .collect();
    insert_rows(
        &mut conn,
        "INSERT INTO languages (id, lang_code)",
        &languages,
    );

    let mut books = Vec::new();
    let mut author_links = Vec::new();
    let mut series_links = Vec::new();
    let mut tag_links = Vec::new();
    let mut publisher_links = Vec::new();
    let mut language_links = Vec::new();
    let mut data = Vec::new();
    let mut read = Vec::new();
    for id in 1..=shape.books {
        let words = 2 + rng.below(4);
        let mut title: Vec<&str> = (0..words).map(|_| WORDS[rng.below(WORDS.len())]).collect();
        if rng.chance(1) {
            title.push(RARE_WORD);
        }
        let title = title.join(" ");
        let in_series = rng.chance(50);
        let index = if in_series { 1 + rng.below(6) } else { 1 };
        books.push(format!(
            "({id}, {}, {index}, '2020-01-01 00:00:00+00:00')",
            quote(&title)
        ));

        let first_author = if id <= 10 && shape.books >= 100 {
            1
        } else {
            2 + rng.skewed(shape.authors - 1)
        };
        let mut book_authors = vec![first_author];
        let extra = match rng.below(100) {
            0..=84 => 0,
            85..=96 => 1,
            _ => 2,
        };
        for _ in 0..extra {
            let author = 2 + rng.skewed(shape.authors - 1);
            if !book_authors.contains(&author) {
                book_authors.push(author);
            }
        }
        for author in book_authors {
            author_links.push(format!("({id}, {author})"));
        }
        if in_series {
            series_links.push(format!("({id}, {})", 1 + rng.skewed(shape.series)));
        }
        let mut book_tags = Vec::new();
        if rng.chance(5) {
            book_tags.push(1);
        }
        let count = 3 + rng.below(4);
        while book_tags.len() < count {
            let tag = 2 + rng.skewed(shape.tags - 1);
            if !book_tags.contains(&tag) {
                book_tags.push(tag);
            }
        }
        for tag in book_tags {
            tag_links.push(format!("({id}, {tag})"));
        }
        if rng.chance(90) {
            publisher_links.push(format!("({id}, {})", 1 + rng.skewed(shape.publishers)));
        }
        let language = if rng.chance(80) {
            1
        } else {
            2 + rng.below(LANGUAGES.len() - 1)
        };
        language_links.push(format!("({id}, {language})"));
        let files = match rng.below(100) {
            0..=4 => 0,
            5..=74 => 1,
            _ => 2,
        };
        let first = rng.below(FORMATS.len());
        for at in 0..files {
            let format = FORMATS[(first + at) % FORMATS.len()];
            data.push(format!("({id}, {}, 1000, 'file')", quote(format)));
        }
        if rng.chance(33) {
            read.push(id);
        }
    }
    insert_rows(
        &mut conn,
        "INSERT INTO books (id, title, series_index, timestamp)",
        &books,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO books_authors_link (book, author)",
        &author_links,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO books_series_link (book, series)",
        &series_links,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO books_tags_link (book, tag)",
        &tag_links,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO books_publishers_link (book, publisher)",
        &publisher_links,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO books_languages_link (book, lang_code)",
        &language_links,
    );
    insert_rows(
        &mut conn,
        "INSERT INTO data (book, format, uncompressed_size, name)",
        &data,
    );
    conn.batch_execute("COMMIT").unwrap();
    drop(conn);

    // The read column, created the way Citadel creates it, then filled in.
    let mut library = Library::open(root).unwrap();
    library.set_book_read_state(BookId(1), false).unwrap();
    let column = library
        .custom_columns()
        .unwrap()
        .into_iter()
        .find(|column| column.label == libcalibre::DEFAULT_READ_COLUMN)
        .unwrap();
    drop(library);
    let mut conn = libcalibre::__internals::establish_connection(root.join("metadata.db")).unwrap();
    conn.batch_execute("BEGIN").unwrap();
    let rows: Vec<String> = read.iter().map(|id| format!("({id}, 1)")).collect();
    insert_rows(
        &mut conn,
        &format!(
            "INSERT OR REPLACE INTO custom_column_{} (book, value)",
            column.id
        ),
        &rows,
    );
    conn.batch_execute("COMMIT").unwrap();
}

/// A generated library of `books` books that outlives the run, so the
/// timing harness builds each size once. Kept in `CITADEL_BENCH_DIR`, or
/// the system's temporary folder.
pub fn cached(books: usize) -> PathBuf {
    let base = std::env::var_os("CITADEL_BENCH_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let root = base.join(format!("citadel-filter-values-{books}-v1"));
    if !root.join("metadata.db").exists() {
        let building = base.join(format!("citadel-filter-values-{books}-v1.building"));
        let _ = std::fs::remove_dir_all(&building);
        std::fs::create_dir_all(&building).unwrap();
        generate(&building, Shape::calibre(books), 42);
        std::fs::rename(&building, &root).unwrap();
    }
    root
}
