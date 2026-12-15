//! A journal of the books and values this handle's own writes touch, for
//! callers that keep an in-memory index of the library and would rather
//! patch it than rebuild it.
//!
//! [`crate::Library::track_changes`] installs `TEMP` triggers on this
//! connection. They live only as long as the connection, Calibre never sees
//! them, and they fire for every row this connection changes, whatever code
//! path wrote it. Each records the book or value it touched together with
//! `total_changes()` at that moment, so a [`ChangeToken`] doubles as a
//! cursor: everything changed after a token was taken is journaled at or
//! after the token's change count.
//!
//! A write by any other connection moves `data_version`, and a schema change
//! moves `schema_version`; the journal can't describe either, so
//! [`crate::Library::changes_since`] answers `None` and the caller rebuilds.

use diesel::connection::SimpleConnection;
use diesel::sql_types::{BigInt, Integer, Text};
use diesel::{sql_query, QueryableByName, RunQueryDsl, SqliteConnection};

use crate::book_links::ChangeToken;
use crate::library::BookListField;
use crate::{BookId, CalibreError};

/// What this handle's own writes changed since a [`ChangeToken`]; see
/// [`crate::Library::changes_since`].
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub struct LibraryChanges {
    /// Where the database stood when the journal was read. Everything up
    /// to it is described here.
    pub token: ChangeToken,
    /// Books added or removed, or whose title, series index, links to
    /// authors, series, tags, publishers or languages, files or read state
    /// changed. A book may be listed although nothing visible changed.
    pub books: Vec<BookId>,
    /// Authors, series, tags, publishers (by id) and languages (by row id)
    /// added, renamed, re-sorted or removed.
    pub values: Vec<(BookListField, i32)>,
}

/// Where the journal starts: changes before it went unrecorded.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Journal {
    /// `total_changes()` when the last trigger was installed.
    since: i64,
    /// The read column the triggers cover.
    read_column: Option<i32>,
}

const VALUE_TABLES: [(BookListField, &str, i32, &str); 5] = [
    (BookListField::Authors, "authors", 0, "id, name, sort"),
    (BookListField::Series, "series", 1, "id, name, sort"),
    (BookListField::Tags, "tags", 2, "id, name"),
    (BookListField::Publishers, "publishers", 3, "id, name, sort"),
    (BookListField::Languages, "languages", 4, "id, lang_code"),
];

/// The tables whose rows name a book, the column that names it, and the
/// columns whose update matters.
const BOOK_TABLES: [(&str, &str, &str); 7] = [
    ("books", "id", "id, title, series_index"),
    ("books_authors_link", "book", "book, author"),
    ("books_series_link", "book", "book, series"),
    ("books_tags_link", "book", "book, tag"),
    ("books_publishers_link", "book", "book, publisher"),
    ("books_languages_link", "book", "book, lang_code"),
    ("data", "book", "book, format"),
];

const PREFIX: &str = "libcalibre_journal_";

/// Statements that journal `key` (an expression over `NEW` or `OLD`).
/// A delete then an insert, rather than `INSERT OR REPLACE`: the statement
/// that fires a trigger can override the conflict clauses inside it.
fn record_book(key: &str) -> String {
    format!(
        "DELETE FROM libcalibre_changed_books WHERE book = {key}; \
         INSERT INTO libcalibre_changed_books (book, at) VALUES ({key}, total_changes());"
    )
}

fn record_value(field: i32, key: &str) -> String {
    format!(
        "DELETE FROM libcalibre_changed_values WHERE field = {field} AND id = {key}; \
         INSERT INTO libcalibre_changed_values (field, id, at) \
         VALUES ({field}, {key}, total_changes());"
    )
}

/// Insert, update and delete triggers on `table` running `record` over
/// `NEW` and `OLD`.
fn triggers(name: &str, table: &str, columns: &str, record: impl Fn(&str) -> String) -> String {
    format!(
        "CREATE TEMP TRIGGER IF NOT EXISTS {PREFIX}{name}_insert AFTER INSERT ON main.{table} \
         BEGIN {new} END; \
         CREATE TEMP TRIGGER IF NOT EXISTS {PREFIX}{name}_update \
         AFTER UPDATE OF {columns} ON main.{table} BEGIN {old} {new} END; \
         CREATE TEMP TRIGGER IF NOT EXISTS {PREFIX}{name}_delete AFTER DELETE ON main.{table} \
         BEGIN {old} END;",
        new = record("NEW"),
        old = record("OLD"),
    )
}

fn trigger_names(read_column: Option<i32>) -> Vec<String> {
    let mut tables: Vec<String> = BOOK_TABLES
        .iter()
        .map(|(table, _, _)| (*table).to_string())
        .chain(
            VALUE_TABLES
                .iter()
                .map(|(_, table, _, _)| format!("value_{table}")),
        )
        .chain(["custom_columns".to_string()])
        .collect();
    if let Some(n) = read_column {
        tables.push(format!("read_{n}"));
    }
    tables
        .iter()
        .flat_map(|table| {
            ["insert", "update", "delete"].map(|kind| format!("{PREFIX}{table}_{kind}"))
        })
        .collect()
}

#[derive(QueryableByName)]
struct NameRow {
    #[diesel(sql_type = Text)]
    name: String,
}

#[derive(QueryableByName)]
struct CountRow {
    #[diesel(sql_type = BigInt)]
    count: i64,
}

#[derive(QueryableByName)]
struct BookRow {
    #[diesel(sql_type = Integer)]
    book: i32,
}

#[derive(QueryableByName)]
struct ValueRow {
    #[diesel(sql_type = Integer)]
    field: i32,
    #[diesel(sql_type = Integer)]
    id: i32,
}

fn total_changes(conn: &mut SqliteConnection) -> Result<i64, CalibreError> {
    Ok(sql_query("SELECT total_changes() AS count")
        .get_result::<CountRow>(conn)?
        .count)
}

/// Installs whatever triggers are missing. Returns the journal as it now
/// stands.
pub(crate) fn track(
    conn: &mut SqliteConnection,
    journal: Option<Journal>,
    read_column: Option<i32>,
) -> Result<Journal, CalibreError> {
    let present: Vec<String> = sql_query(format!(
        "SELECT name FROM sqlite_temp_master WHERE type = 'trigger' AND name LIKE '{PREFIX}%'"
    ))
    .load::<NameRow>(conn)?
    .into_iter()
    .map(|row| row.name)
    .collect();
    let expected = trigger_names(read_column);
    if let Some(journal) = journal.filter(|journal| journal.read_column == read_column) {
        if expected.iter().all(|name| present.contains(name)) {
            return Ok(journal);
        }
    }
    let mut sql = String::from(
        "CREATE TEMP TABLE IF NOT EXISTS libcalibre_changed_books \
             (book INTEGER PRIMARY KEY, at INTEGER NOT NULL); \
         CREATE TEMP TABLE IF NOT EXISTS libcalibre_changed_values \
             (field INTEGER NOT NULL, id INTEGER NOT NULL, at INTEGER NOT NULL, \
              PRIMARY KEY (field, id)); \
         CREATE TEMP TABLE IF NOT EXISTS libcalibre_changed_columns (at INTEGER NOT NULL);",
    );
    // A read column's triggers from an earlier label or column go.
    for name in present.iter().filter(|name| !expected.contains(name)) {
        sql.push_str(&format!("DROP TRIGGER IF EXISTS temp.{name};"));
    }
    for (table, key, columns) in BOOK_TABLES {
        sql.push_str(&triggers(table, table, columns, |row| {
            record_book(&format!("{row}.{key}"))
        }));
    }
    for (_, table, field, columns) in VALUE_TABLES {
        sql.push_str(&triggers(
            &format!("value_{table}"),
            table,
            columns,
            |row| record_value(field, &format!("{row}.id")),
        ));
    }
    sql.push_str(&triggers(
        "custom_columns",
        "custom_columns",
        "id, label, datatype, is_multiple, mark_for_delete, normalized",
        |_| "INSERT INTO libcalibre_changed_columns (at) VALUES (total_changes());".into(),
    ));
    if let Some(n) = read_column {
        sql.push_str(&triggers(
            &format!("read_{n}"),
            &format!("custom_column_{n}"),
            "book, value",
            |row| record_book(&format!("{row}.book")),
        ));
    }
    conn.batch_execute(&sql)?;
    Ok(Journal {
        since: total_changes(conn)?,
        read_column,
    })
}

/// The journal since `since`, or `None` if something it doesn't record may
/// have changed: see [`crate::Library::changes_since`].
pub(crate) fn since(
    conn: &mut SqliteConnection,
    journal: Option<Journal>,
    since: &ChangeToken,
    now: ChangeToken,
) -> Result<Option<LibraryChanges>, CalibreError> {
    let Some(journal) = journal else {
        return Ok(None);
    };
    if !now.only_own_writes_since(since) || since.total_changes() < journal.since {
        return Ok(None);
    }
    let at = since.total_changes();
    let columns: CountRow = sql_query(format!(
        "SELECT count(*) AS count FROM temp.libcalibre_changed_columns WHERE at >= {at}"
    ))
    .get_result(conn)?;
    if columns.count > 0 {
        return Ok(None);
    }
    let books = sql_query(format!(
        "SELECT book FROM temp.libcalibre_changed_books WHERE at >= {at} ORDER BY book"
    ))
    .load::<BookRow>(conn)?
    .into_iter()
    .map(|row| BookId(row.book))
    .collect();
    let values = sql_query(format!(
        "SELECT field, id FROM temp.libcalibre_changed_values WHERE at >= {at} ORDER BY field, id"
    ))
    .load::<ValueRow>(conn)?
    .into_iter()
    .filter_map(|row| {
        VALUE_TABLES
            .iter()
            .find(|(_, _, field, _)| *field == row.field)
            .map(|(field, _, _, _)| (*field, row.id))
    })
    .collect();
    Ok(Some(LibraryChanges {
        token: now,
        books,
        values,
    }))
}
