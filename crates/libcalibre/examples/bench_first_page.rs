//! Time the first title-sorted page of a library, computed without a stored
//! order: read every `books.sort`, take an 8-byte primary prefix of each
//! (ASCII fast path, ICU4X for the rest), keep the 100 smallest, and order
//! prefix ties with a full ICU4X comparison. Compares the result and its cost
//! with `query_books`, which sorts by `collation_key()` in SQL.
//!
//! Usage:
//!
//! ```sh
//! cargo run --release -p libcalibre --example bench_first_page -- \
//!     --library /path/to/library [--runs 9]
//! ```

use std::time::Instant;

use diesel::sql_types::{Integer, Nullable, Text};
use diesel::{sql_query, QueryableByName, RunQueryDsl};

use libcalibre::__internals::{compare, establish_connection, primary_prefix};
use libcalibre::{BookQuery, BookSortOrder, Library};

const PAGE_SIZE: usize = 100;

#[derive(QueryableByName)]
struct SortRow {
    #[diesel(sql_type = Integer)]
    id: i32,
    #[diesel(sql_type = Nullable<Text>)]
    sort: Option<String>,
}

fn sort_bytes(row: &SortRow) -> &[u8] {
    row.sort.as_deref().unwrap_or("").as_bytes()
}

/// The ids of the first page, in the order of `collation_key(books.sort)`
/// with the id as a tiebreak.
fn first_page(rows: &[SortRow]) -> Vec<i32> {
    let mut candidates: Vec<(u64, usize)> = rows
        .iter()
        .enumerate()
        .map(|(index, row)| (primary_prefix(sort_bytes(row)), index))
        .collect();
    if candidates.len() > PAGE_SIZE {
        candidates.select_nth_unstable(PAGE_SIZE - 1);
        let cut = candidates[PAGE_SIZE - 1].0;
        candidates.retain(|(prefix, _)| *prefix <= cut);
    }
    candidates.sort_unstable_by(|(prefix_a, a), (prefix_b, b)| {
        prefix_a
            .cmp(prefix_b)
            .then_with(|| compare(sort_bytes(&rows[*a]), sort_bytes(&rows[*b])))
            .then(rows[*a].id.cmp(&rows[*b].id))
    });
    candidates
        .into_iter()
        .take(PAGE_SIZE)
        .map(|(_, index)| rows[index].id)
        .collect()
}

fn median_ms<R>(label: &str, runs: usize, mut scenario: impl FnMut() -> R) -> R {
    let mut times = Vec::with_capacity(runs);
    let mut result = None;
    for _ in 0..runs {
        let start = Instant::now();
        result = Some(scenario());
        times.push(start.elapsed().as_secs_f64() * 1000.0);
    }
    times.sort_by(|a, b| a.total_cmp(b));
    println!(
        "| {label} | {:.2} | {:.2} | {:.2} |",
        times[0],
        times[runs / 2],
        times[runs - 1]
    );
    result.expect("at least one run")
}

fn parse_args() -> Result<(String, usize), String> {
    let mut library = None;
    let mut runs = 9;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--library" => library = Some(args.next().ok_or("--library requires a path")?),
            "--runs" => {
                runs = args
                    .next()
                    .ok_or("--runs requires a number")?
                    .parse()
                    .map_err(|_| "invalid --runs")?;
            }
            other => return Err(format!("unknown argument: {other}")),
        }
    }
    Ok((library.ok_or("--library <path> is required")?, runs.max(1)))
}

fn main() -> Result<(), String> {
    let (library_root, runs) = parse_args()?;
    let db_path = format!("{library_root}/metadata.db");
    let mut conn = establish_connection(&db_path).map_err(|e| e.to_string())?;
    let mut library = Library::open(&library_root).map_err(|e| e.to_string())?;
    let page_query = || BookQuery {
        sort: BookSortOrder::TitleAsc,
        limit: Some(PAGE_SIZE as i64),
        ..BookQuery::default()
    };

    let rows: Vec<SortRow> = sql_query("SELECT id, sort FROM books")
        .load(&mut conn)
        .map_err(|e| e.to_string())?;
    let ascii = rows.iter().filter(|row| sort_bytes(row).is_ascii()).count();
    println!(
        "Library: {library_root}\nBooks: {}, ASCII sort titles: {ascii}\n",
        rows.len()
    );

    println!("| Scenario ({runs} runs, ms) | min | median | max |");
    println!("| --- | ---: | ---: | ---: |");
    median_ms("read every books.sort", runs, || {
        sql_query("SELECT id, sort FROM books")
            .load::<SortRow>(&mut conn)
            .expect("read books.sort")
    });
    median_ms("8-byte prefix of every sort title", runs, || {
        rows.iter()
            .map(|row| primary_prefix(sort_bytes(row)))
            .collect::<Vec<_>>()
    });
    let ids = median_ms(
        "first page ids from nothing (read + prefixes + ties)",
        runs,
        || {
            let rows: Vec<SortRow> = sql_query("SELECT id, sort FROM books")
                .load(&mut conn)
                .expect("read books.sort");
            first_page(&rows)
        },
    );
    let page = median_ms(
        "query_books first page (collation_key in SQL)",
        runs,
        || library.query_books(page_query()).expect("query_books"),
    );

    let expected: Vec<i32> = page.items.iter().map(|book| book.id.as_i32()).collect();
    if ids != expected {
        return Err("the prefix order differs from query_books".to_string());
    }
    println!("\nThe prefix order returns exactly the page that query_books returns.");
    Ok(())
}
