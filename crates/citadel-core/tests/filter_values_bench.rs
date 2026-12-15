//! Timing harness for the Filter menu's values. Ignored by default; run
//!
//! ```sh
//! cargo test --release -p citadel-core --test filter_values_bench -- --ignored --nocapture
//! ```
//!
//! It generates Calibre-shaped libraries of 10k and 100k books once (in
//! `CITADEL_BENCH_DIR` or the temporary folder) and prints, per scope, the
//! p50 and p95 of the service call (change check plus in-memory index) and
//! of the same answer from SQL alone, the index's build time and its size,
//! and the first call after an edit: patched by a delta, and rebuilt.

mod support;

use std::time::{Duration, Instant};

use citadel_core::{
    contracts::{BookListField, FilterValuesQuery, LibraryBookQuery},
    filter_values::FilterValueCache,
    library::LibraryService,
    AssetUrlBuilder,
};
use libcalibre::Library;
use support::synthetic_library::{self, BROAD_TAG, RARE_WORD, TEN_BOOK_AUTHOR};

const RUNS: usize = 41;

fn percentiles(mut samples: Vec<Duration>) -> (Duration, Duration) {
    samples.sort();
    let at = |q: f64| samples[((samples.len() - 1) as f64 * q).round() as usize];
    (at(0.5), at(0.95))
}

fn ms(duration: Duration) -> String {
    format!("{:.2}", duration.as_secs_f64() * 1000.0)
}

fn time(mut run: impl FnMut()) -> (Duration, Duration) {
    run();
    percentiles(
        (0..RUNS)
            .map(|_| {
                let start = Instant::now();
                run();
                start.elapsed()
            })
            .collect(),
    )
}

fn id_of(library: &mut Library, sql_field: BookListField, name: &str) -> String {
    let index = FilterValueCache::new();
    let page = LibraryService::new(library, &AssetUrlBuilder)
        .list_filter_values(
            &index,
            FilterValuesQuery {
                query: LibraryBookQuery::default(),
                field: sql_field,
                search: Some(name.to_string()),
                limit: Some(1),
                at: None,
            },
        )
        .unwrap();
    match &page.values[0].value {
        citadel_core::contracts::FilterValueId::Number(id) => id.to_string(),
        citadel_core::contracts::FilterValueId::Text(id) => id.clone(),
    }
}

fn bench(books: usize) {
    let root = synthetic_library::cached(books);
    let mut library = Library::open_read_only(&root).unwrap();
    let corey = id_of(&mut library, BookListField::Authors, TEN_BOOK_AUTHOR);
    let fantasy: i32 = id_of(&mut library, BookListField::Tags, BROAD_TAG)
        .parse()
        .unwrap();

    let cache = FilterValueCache::new();
    let start = Instant::now();
    let index = cache.index(&mut library).unwrap();
    let build = start.elapsed();
    println!(
        "\n{books} books: index built in {} ms, about {:.1} MiB",
        ms(build),
        index.heap_bytes() as f64 / (1024.0 * 1024.0)
    );
    let start = Instant::now();
    let links = library.book_links().unwrap();
    println!("  (of which reading the links: {} ms)", ms(start.elapsed()));
    drop(links);
    let (token_p50, _) = time(|| {
        library.change_token().unwrap();
    });
    println!("  change check: {} ms", ms(token_p50));

    let scopes: Vec<(&str, LibraryBookQuery)> = vec![
        ("whole library", LibraryBookQuery::default()),
        (
            "one author (10 books)",
            LibraryBookQuery {
                author_ids: vec![corey.clone()],
                ..LibraryBookQuery::default()
            },
        ),
        (
            "one tag (1 in 20 books)",
            LibraryBookQuery {
                tag_ids: vec![fantasy],
                ..LibraryBookQuery::default()
            },
        ),
        (
            "3 conditions",
            LibraryBookQuery {
                tag_ids: vec![fantasy],
                languages: vec!["eng".into()],
                excluded_formats: vec!["PDF".into()],
                ..LibraryBookQuery::default()
            },
        ),
        (
            "text search",
            LibraryBookQuery {
                text: Some(RARE_WORD.into()),
                ..LibraryBookQuery::default()
            },
        ),
    ];
    let fields = [
        BookListField::Authors,
        BookListField::Series,
        BookListField::Tags,
        BookListField::Publishers,
        BookListField::Languages,
        BookListField::Formats,
    ];
    println!(
        "  {:<24} {:<11} {:>9} {:>9} {:>11} {:>11} {:>7}",
        "scope", "field", "p50 ms", "p95 ms", "SQL p50", "SQL p95", "values"
    );
    for (name, query) in &scopes {
        for field in fields {
            let request = FilterValuesQuery {
                query: query.clone(),
                field,
                search: None,
                limit: Some(200),
                at: None,
            };
            let mut count = 0;
            let (p50, p95) = time(|| {
                count = LibraryService::new(&mut library, &AssetUrlBuilder)
                    .list_filter_values(&cache, request.clone())
                    .unwrap()
                    .values
                    .len();
            });
            let calibre_query = calibre(query);
            let (sql50, sql95) = time(|| {
                library
                    .query_field_values(
                        &citadel_core::filter_values::scope_for(&calibre_query, field.into()),
                        field.into(),
                        None,
                        Some(201),
                    )
                    .unwrap();
            });
            println!(
                "  {:<24} {:<11} {:>9} {:>9} {:>11} {:>11} {:>7}",
                name,
                format!("{field:?}"),
                ms(p50),
                ms(p95),
                ms(sql50),
                ms(sql95),
                count
            );
        }
        let (p50, p95) = time(|| {
            LibraryService::new(&mut library, &AssetUrlBuilder)
                .list_filter_fields(&cache, query.clone())
                .unwrap();
        });
        println!(
            "  {:<24} {:<11} {:>9} {:>9}",
            name,
            "(fields)",
            ms(p50),
            ms(p95)
        );
    }
    for search in ["an", "corey", "e"] {
        let request = FilterValuesQuery {
            query: LibraryBookQuery::default(),
            field: BookListField::Authors,
            search: Some(search.into()),
            limit: Some(200),
            at: None,
        };
        let (p50, p95) = time(|| {
            LibraryService::new(&mut library, &AssetUrlBuilder)
                .list_filter_values(&cache, request.clone())
                .unwrap();
        });
        let (sql50, sql95) = time(|| {
            library
                .query_field_values(
                    &libcalibre::BookQuery::default(),
                    libcalibre::BookListField::Authors,
                    Some(search),
                    Some(201),
                )
                .unwrap();
        });
        println!(
            "  {:<24} {:<11} {:>9} {:>9} {:>11} {:>11}",
            format!("authors search {search:?}"),
            "Authors",
            ms(p50),
            ms(p95),
            ms(sql50),
            ms(sql95)
        );
    }
}

/// The libcalibre query a service call runs, for the SQL comparison.
fn calibre(query: &LibraryBookQuery) -> libcalibre::BookQuery {
    libcalibre::BookQuery {
        text: query.text.clone(),
        author_ids: query
            .author_ids
            .iter()
            .map(|id| libcalibre::AuthorId(id.parse().unwrap()))
            .collect(),
        tag_ids: query.tag_ids.clone(),
        languages: query.languages.clone(),
        excluded_formats: query.excluded_formats.clone(),
        ..libcalibre::BookQuery::default()
    }
}

#[test]
#[ignore = "timing harness: run with --release --ignored --nocapture"]
fn filter_values_timings() {
    bench(10_000);
    bench(100_000);
}

/// The first Filter menu call after an edit of one book, and of 500 books,
/// on a writable copy of the generated library: with the index patched by a
/// delta (and the patching alone), and with it rebuilt as before deltas.
fn edit_timings(books: usize) {
    let source = synthetic_library::cached(books);
    let copy = tempfile::tempdir().unwrap();
    std::fs::copy(source.join("metadata.db"), copy.path().join("metadata.db")).unwrap();
    let mut library = Library::open(copy.path()).unwrap();
    let cache = FilterValueCache::new();
    let request = FilterValuesQuery {
        query: LibraryBookQuery::default(),
        field: BookListField::Tags,
        search: None,
        limit: Some(200),
        at: None,
    };
    let first_call = |library: &mut Library, cache: &FilterValueCache| {
        let start = Instant::now();
        LibraryService::new(library, &AssetUrlBuilder)
            .list_filter_values(cache, request.clone())
            .unwrap();
        start.elapsed()
    };
    let patch = |library: &mut Library, cache: &FilterValueCache| {
        let start = Instant::now();
        cache.index(library).unwrap();
        start.elapsed()
    };
    first_call(&mut library, &cache);
    let edit = |library: &mut Library, book: usize, run: usize| {
        library
            .update_book(
                libcalibre::BookId::from(1 + (book % books) as i32),
                libcalibre::BookUpdate {
                    tags: Some(vec![format!("edited {run}"), BROAD_TAG.to_string()]),
                    publisher: Some(format!("Publisher {}", run % 3)),
                    ..libcalibre::BookUpdate::default()
                },
            )
            .unwrap();
    };
    let report =
        |what: &str, call: Vec<Duration>, patching: Vec<Duration>, rebuilt: Vec<Duration>| {
            let (call50, call95) = percentiles(call);
            let (patch50, patch95) = percentiles(patching);
            let (rebuilt50, rebuilt95) = percentiles(rebuilt);
            println!(
                "{books} books, first call after {what}: delta p50 {} / p95 {} ms \
             (patching alone p50 {} / p95 {} ms), rebuild p50 {} / p95 {} ms",
                ms(call50),
                ms(call95),
                ms(patch50),
                ms(patch95),
                ms(rebuilt50),
                ms(rebuilt95)
            );
        };
    let (mut call, mut patching, mut rebuilt) = (Vec::new(), Vec::new(), Vec::new());
    let runs = 11;
    for run in 0..runs {
        edit(&mut library, run * 37, run);
        patching.push(patch(&mut library, &cache));
        edit(&mut library, run * 41, run + 100);
        call.push(first_call(&mut library, &cache));
        edit(&mut library, run * 43, run + 200);
        cache.clear();
        rebuilt.push(first_call(&mut library, &cache));
    }
    report("a one-book edit", call, patching, rebuilt);
    let (mut call, mut patching, mut rebuilt) = (Vec::new(), Vec::new(), Vec::new());
    let bulk = 5;
    for run in 0..bulk {
        for at in 0..500 {
            edit(&mut library, (run * 500 + at) * 7, run);
        }
        patching.push(patch(&mut library, &cache));
        for at in 0..500 {
            edit(&mut library, (run * 500 + at) * 11, run + 100);
        }
        call.push(first_call(&mut library, &cache));
        for at in 0..500 {
            edit(&mut library, (run * 500 + at) * 13, run + 200);
        }
        cache.clear();
        rebuilt.push(first_call(&mut library, &cache));
    }
    report("a 500-book edit", call, patching, rebuilt);
    // Only clear() rebuilt: every other change went in as a delta.
    let refreshes = cache.refreshes();
    assert_eq!(refreshes.deltas, 2 * (runs + bulk) as u64, "{refreshes:?}");
}

#[test]
#[ignore = "timing harness: run with --release --ignored --nocapture"]
fn filter_index_edit_timings() {
    edit_timings(10_000);
    edit_timings(100_000);
}

#[test]
#[ignore = "timing harness: run with --release --ignored --nocapture"]
fn filter_index_build_timings() {
    for books in [10_000, 100_000] {
        let root = synthetic_library::cached(books);
        let mut library = Library::open_read_only(&root).unwrap();
        let (read50, read95) = time(|| {
            library.book_links().unwrap();
        });
        let (build50, build95) = time(|| {
            FilterValueCache::new().index(&mut library).unwrap();
        });
        println!(
            "{books} books: reading the links p50 {} / p95 {} ms, whole build p50 {} / p95 {} ms",
            ms(read50),
            ms(read95),
            ms(build50),
            ms(build95)
        );
    }
}
