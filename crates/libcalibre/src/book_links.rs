//! Raw scans of the books and their value links, for callers that keep
//! their own in-memory index of the library, and the token that tells them
//! when to rebuild it.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

use diesel::prelude::*;
use diesel::sql_types::{BigInt, Bool, Integer, Text};
use diesel::{sql_query, QueryableByName, RunQueryDsl, SqliteConnection};

use crate::library::BookListField;
use crate::{BookId, CalibreError};

static NEXT_CONNECTION: AtomicU64 = AtomicU64::new(1);

/// A number no other [`crate::Library`] in this process has, for
/// [`ChangeToken`].
pub(crate) fn next_connection_serial() -> u64 {
    NEXT_CONNECTION.fetch_add(1, Ordering::Relaxed)
}

/// Where a library's database stood when [`crate::Library::change_token`]
/// was called. Two tokens from the same [`crate::Library`] are equal only if
/// nothing was written in between: not by this handle, not by another
/// connection or process (Calibre included), and no schema change. Tokens
/// from different handles never compare equal.
///
/// A token may change without a visible change (a rolled-back write counts),
/// never the other way round.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct ChangeToken {
    connection: u64,
    data_version: i64,
    total_changes: i64,
    schema_version: i64,
}

impl ChangeToken {
    /// Whether every change between `earlier` and this token, if any, was
    /// made through the same handle: no other connection or process
    /// committed in between, and the schema stayed as it was. Such changes
    /// are what [`crate::Library::changes_since`] describes.
    pub fn only_own_writes_since(&self, earlier: &ChangeToken) -> bool {
        self.connection == earlier.connection
            && self.data_version == earlier.data_version
            && self.schema_version == earlier.schema_version
    }

    pub(crate) fn total_changes(&self) -> i64 {
        self.total_changes
    }

    /// Whether a cache built at `self` still describes the database at
    /// `now`. For the same handle every own write moves `total_changes`;
    /// for two handles on the same database, equal `data_version` and
    /// `schema_version` mean no commit changed it between them.
    pub fn covers(&self, now: &ChangeToken) -> bool {
        if self.connection == now.connection {
            self == now
        } else {
            self.data_version == now.data_version && self.schema_version == now.schema_version
        }
    }
}

#[derive(QueryableByName)]
struct TokenRow {
    #[diesel(sql_type = BigInt)]
    data_version: i64,
    #[diesel(sql_type = BigInt)]
    total_changes: i64,
    #[diesel(sql_type = BigInt)]
    schema_version: i64,
}

pub(crate) fn change_token(
    conn: &mut SqliteConnection,
    connection: u64,
) -> Result<ChangeToken, CalibreError> {
    // `data_version` moves when another connection commits; `total_changes()`
    // counts this connection's own row changes, triggers included.
    let row: TokenRow = sql_query(
        "SELECT (SELECT data_version FROM pragma_data_version) AS data_version, \
                total_changes() AS total_changes, \
                (SELECT schema_version FROM pragma_schema_version) AS schema_version",
    )
    .get_result(conn)?;
    Ok(ChangeToken {
        connection,
        data_version: row.data_version,
        total_changes: row.total_changes,
        schema_version: row.schema_version,
    })
}

/// What identifies a value of one of [`BookListField`]'s fields, as the
/// [`crate::BookQuery`] lists take it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum FieldValueId {
    /// An author's, series', tag's or publisher's row id.
    Id(i32),
    /// A language code as stored (e.g. `fra`), or a file format in upper
    /// case (e.g. `EPUB`).
    Code(String),
}

/// One value of a field: an author, series, tag, publisher, language or
/// format.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub struct FieldValue {
    /// The value, as the query lists take it.
    pub id: FieldValueId,
    /// Its name: the author's, series', tag's or publisher's name, the
    /// language code, or the format.
    pub name: String,
    /// What the field's order compares first: the sort name of an author,
    /// series or publisher (its name when it has none), a tag's name, the
    /// language code or the format.
    pub sort_name: String,
}

impl FieldValue {
    /// Where the value goes in `field`'s order, the order
    /// [`crate::Library::query_field_values`] lists values in: keys of two
    /// values of one field compare as the values do.
    pub fn order_key(&self, field: BookListField) -> FieldOrderKey {
        let id = match self.id {
            FieldValueId::Id(id) => id,
            FieldValueId::Code(_) => 0,
        };
        match field {
            // `collation_key(sort), name COLLATE NOCASE, id`.
            BookListField::Authors
            | BookListField::Series
            | BookListField::Tags
            | BookListField::Publishers => FieldOrderKey {
                collation: crate::collation::collation_key(self.sort_name.as_bytes()),
                text: nocase(&self.name),
                id,
            },
            // `lang_code COLLATE NOCASE`, unique.
            BookListField::Languages => FieldOrderKey {
                collation: Vec::new(),
                text: nocase(&self.sort_name),
                id,
            },
            // `upper(format)`, bytewise.
            BookListField::Formats => FieldOrderKey {
                collation: Vec::new(),
                text: self.sort_name.as_bytes().to_vec(),
                id,
            },
        }
    }
}

/// SQLite's `NOCASE` comparison as bytes: ASCII letters in lower case.
fn nocase(text: &str) -> Vec<u8> {
    text.bytes().map(|byte| byte.to_ascii_lowercase()).collect()
}

/// A value's place in its field's order, from [`FieldValue::order_key`].
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct FieldOrderKey {
    collation: Vec<u8>,
    text: Vec<u8>,
    id: i32,
}

/// Every value of one field and which books link to it.
#[derive(Clone, Debug, Default)]
#[non_exhaustive]
pub struct FieldLinks {
    /// From [`crate::Library::book_links`], every value, in the order
    /// [`crate::Library::query_field_values`] lists them: by sort name
    /// (authors, series, publishers) or name (tags) in the Unicode order,
    /// by code, or by format. From [`crate::Library::book_links_for`], the
    /// values the books link to, by id.
    pub values: Vec<FieldValue>,
    /// `(book, index into values)`, by book. A book links to a value at most
    /// once. Links to a value that does not exist are left out.
    pub links: Vec<(BookId, u32)>,
}

/// One book, as [`BookLinks`] has it.
#[derive(Clone, Debug)]
#[non_exhaustive]
pub struct BookLinkRow {
    /// The book's id.
    pub id: BookId,
    /// The book's title.
    pub title: String,
    /// Its series index is exactly 1: book one, if it is in a series.
    pub series_index_one: bool,
    /// The library's read column marks it read.
    pub is_read: bool,
}

/// Every book with its links to authors, series, tags, publishers,
/// languages and formats, read in one transaction. Returned by
/// [`crate::Library::book_links`].
#[derive(Clone, Debug, Default)]
#[non_exhaustive]
pub struct BookLinks {
    /// Every book, by id.
    pub books: Vec<BookLinkRow>,
    /// Whether the library's read column exists.
    pub has_read_column: bool,
    /// Authors.
    pub authors: FieldLinks,
    /// Series.
    pub series: FieldLinks,
    /// Tags.
    pub tags: FieldLinks,
    /// Publishers.
    pub publishers: FieldLinks,
    /// Languages.
    pub languages: FieldLinks,
    /// Formats, in upper case.
    pub formats: FieldLinks,
}

impl BookLinks {
    /// The links of one field.
    pub fn field(&self, field: BookListField) -> &FieldLinks {
        match field {
            BookListField::Authors => &self.authors,
            BookListField::Series => &self.series,
            BookListField::Tags => &self.tags,
            BookListField::Publishers => &self.publishers,
            BookListField::Languages => &self.languages,
            BookListField::Formats => &self.formats,
        }
    }
}

/// How one field's values are listed by
/// [`crate::queries::books::field_values`].
pub(crate) struct FieldSql {
    /// Selects `id` (an integer, or NULL for codes), `name`, `code` (the
    /// text id, or NULL) and `sort` (what the order compares first) of
    /// every value, aliased `v`.
    pub values: &'static str,
    /// The value's name, over `v`.
    pub name: &'static str,
    /// Ends `ORDER BY`, after any search rank. [`FieldValue::order_key`]
    /// orders the same way.
    pub order: &'static str,
    /// Selects `book` and `value`, the value's id: integer for entities,
    /// `code` text for languages and formats.
    pub links: &'static str,
}

pub(crate) fn field_sql(field: BookListField) -> FieldSql {
    match field {
        BookListField::Authors => FieldSql {
            values: "SELECT v.id AS id, v.name AS name, NULL AS code, \
                     COALESCE(v.sort, v.name) AS sort FROM authors v",
            name: "v.name",
            order: "collation_key(COALESCE(v.sort, v.name)), v.name, v.id",
            links: "SELECT book, author AS value FROM books_authors_link",
        },
        BookListField::Series => FieldSql {
            values: "SELECT v.id AS id, v.name AS name, NULL AS code, \
                     COALESCE(v.sort, v.name) AS sort FROM series v",
            name: "v.name",
            order: "collation_key(COALESCE(v.sort, v.name)), v.name, v.id",
            links: "SELECT book, series AS value FROM books_series_link",
        },
        BookListField::Tags => FieldSql {
            values: "SELECT v.id AS id, v.name AS name, NULL AS code, v.name AS sort FROM tags v",
            name: "v.name",
            order: "collation_key(v.name), v.name, v.id",
            links: "SELECT book, tag AS value FROM books_tags_link",
        },
        BookListField::Publishers => FieldSql {
            values: "SELECT v.id AS id, v.name AS name, NULL AS code, \
                     COALESCE(v.sort, v.name) AS sort FROM publishers v",
            name: "v.name",
            order: "collation_key(COALESCE(v.sort, v.name)), v.name, v.id",
            links: "SELECT book, publisher AS value FROM books_publishers_link",
        },
        BookListField::Languages => FieldSql {
            values: "SELECT v.id AS id, v.lang_code AS name, v.lang_code AS code, \
                     v.lang_code AS sort FROM languages v",
            name: "v.lang_code",
            order: "v.lang_code, v.id",
            links: "SELECT book, lang_code AS value FROM books_languages_link",
        },
        BookListField::Formats => FieldSql {
            values: "SELECT DISTINCT NULL AS id, upper(format) AS name, upper(format) AS code, \
                     upper(format) AS sort FROM data v",
            name: "upper(v.format)",
            order: "upper(v.format)",
            links: "SELECT DISTINCT book, upper(format) AS value FROM data",
        },
    }
}

#[derive(QueryableByName)]
pub(crate) struct ValueRow {
    #[diesel(sql_type = diesel::sql_types::Nullable<Integer>)]
    pub id: Option<i32>,
    #[diesel(sql_type = Text)]
    pub name: String,
    #[diesel(sql_type = diesel::sql_types::Nullable<Text>)]
    pub code: Option<String>,
    #[diesel(sql_type = Text)]
    pub sort: String,
}

impl ValueRow {
    pub(crate) fn into_value(self) -> FieldValue {
        FieldValue {
            id: match (self.code, self.id) {
                (Some(code), _) => FieldValueId::Code(code),
                (None, Some(id)) => FieldValueId::Id(id),
                (None, None) => FieldValueId::Code(self.name.clone()),
            },
            name: self.name,
            sort_name: self.sort,
        }
    }
}

/// The table of an author, series, tag or publisher field: its name, what
/// its order compares first, its link table and the link's value column.
fn entity_table(
    field: BookListField,
) -> Option<(&'static str, &'static str, &'static str, &'static str)> {
    match field {
        BookListField::Authors => Some((
            "authors",
            "COALESCE(v.sort, v.name)",
            "books_authors_link",
            "author",
        )),
        BookListField::Series => Some((
            "series",
            "COALESCE(v.sort, v.name)",
            "books_series_link",
            "series",
        )),
        BookListField::Tags => Some(("tags", "v.name", "books_tags_link", "tag")),
        BookListField::Publishers => Some((
            "publishers",
            "COALESCE(v.sort, v.name)",
            "books_publishers_link",
            "publisher",
        )),
        BookListField::Languages | BookListField::Formats => None,
    }
}

const ENTITY_FIELDS: [BookListField; 4] = [
    BookListField::Authors,
    BookListField::Series,
    BookListField::Tags,
    BookListField::Publishers,
];

fn entity_value(id: i32, name: String, sort_name: String) -> FieldValue {
    FieldValue {
        id: FieldValueId::Id(id),
        name,
        sort_name,
    }
}

fn code_value(code: String) -> FieldValue {
    FieldValue {
        id: FieldValueId::Code(code.clone()),
        name: code.clone(),
        sort_name: code,
    }
}

/// `values` in `field`'s order.
fn ordered(field: BookListField, values: Vec<FieldValue>) -> Vec<FieldValue> {
    let mut keyed: Vec<(FieldOrderKey, FieldValue)> = values
        .into_iter()
        .map(|value| (value.order_key(field), value))
        .collect();
    keyed.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    keyed.into_iter().map(|(_, value)| value).collect()
}

/// Every value of an author, series, tag or publisher field, unordered.
fn entity_values(
    conn: &mut SqliteConnection,
    field: BookListField,
    filter: &str,
) -> Result<Vec<FieldValue>, CalibreError> {
    let Some((table, sort, _, _)) = entity_table(field) else {
        return Ok(Vec::new());
    };
    let rows: Vec<(i32, String, String)> = diesel::dsl::sql::<(Integer, Text, Text)>(&format!(
        "SELECT v.id, v.name, {sort} FROM {table} v {filter}"
    ))
    .load(conn)?;
    Ok(rows
        .into_iter()
        .map(|(id, name, sort)| entity_value(id, name, sort))
        .collect())
}

/// Every language, by row id, unordered.
fn language_rows(
    conn: &mut SqliteConnection,
    filter: &str,
) -> Result<Vec<(i32, String)>, CalibreError> {
    Ok(diesel::dsl::sql::<(Integer, Text)>(&format!(
        "SELECT v.id, v.lang_code FROM languages v {filter}"
    ))
    .load(conn)?)
}

/// `values` (ordered) and `(book, value id)` pairs as [`FieldLinks`],
/// dropping links to values that aren't there.
fn links_to<K: std::hash::Hash + Eq>(
    values: Vec<FieldValue>,
    key: impl Fn(&FieldValue) -> K,
    pairs: impl Iterator<Item = (i32, K)>,
) -> FieldLinks {
    let at: HashMap<K, u32> = values
        .iter()
        .enumerate()
        .map(|(at, value)| (key(value), position(at)))
        .collect();
    let mut links: Vec<(BookId, u32)> = pairs
        .filter_map(|(book, value)| at.get(&value).map(|&at| (BookId(book), at)))
        .collect();
    if !links.is_sorted_by_key(|&(book, at)| (book.as_i32(), at)) {
        links.sort_unstable_by_key(|&(book, at)| (book.as_i32(), at));
    }
    links.dedup();
    FieldLinks { values, links }
}

fn entity_id(value: &FieldValue) -> i32 {
    match value.id {
        FieldValueId::Id(id) => id,
        FieldValueId::Code(_) => 0,
    }
}

fn code_of(value: &FieldValue) -> String {
    match &value.id {
        FieldValueId::Code(code) => code.clone(),
        FieldValueId::Id(id) => id.to_string(),
    }
}

/// Upper case as SQLite's `upper()` gives it.
fn format_code(format: &str) -> String {
    format.to_ascii_uppercase()
}

/// The links of the formats in `rows` of `(book, format)`.
fn format_links(rows: Vec<(i32, String)>) -> FieldLinks {
    let pairs: Vec<(i32, String)> = rows
        .into_iter()
        .map(|(book, format)| (book, format_code(&format)))
        .collect();
    let mut codes: Vec<String> = pairs.iter().map(|(_, code)| code.clone()).collect();
    codes.sort_unstable();
    codes.dedup();
    let values = codes.into_iter().map(code_value).collect();
    links_to(values, code_of, pairs.into_iter())
}

/// The links of the languages in `rows` of `(book, language row id)`, with
/// `languages` the rows they may name.
fn language_links(languages: Vec<(i32, String)>, rows: Vec<(i32, i32)>) -> FieldLinks {
    let code_by_row: HashMap<i32, String> = languages.iter().cloned().collect();
    let mut seen = std::collections::HashSet::new();
    let values: Vec<FieldValue> = languages
        .into_iter()
        .filter(|(_, code)| seen.insert(code.clone()))
        .map(|(_, code)| code_value(code))
        .collect();
    let values = ordered(BookListField::Languages, values);
    links_to(
        values,
        code_of,
        rows.into_iter()
            .filter_map(|(book, row)| code_by_row.get(&row).map(|code| (book, code.clone()))),
    )
}

/// Reads `(book, is read)` for the books in `filter` of the read column.
fn read_books(
    conn: &mut SqliteConnection,
    read_column: Option<i32>,
    filter: &str,
) -> Result<Vec<i32>, CalibreError> {
    let Some(n) = read_column else {
        return Ok(Vec::new());
    };
    let mut read: Vec<i32> = diesel::dsl::sql::<Integer>(&format!(
        "SELECT rc.book FROM custom_column_{n} rc WHERE rc.value != 0 {filter}"
    ))
    .load(conn)?;
    read.sort_unstable();
    Ok(read)
}

fn book_rows(rows: Vec<(i32, String, bool)>, read: &[i32]) -> Vec<BookLinkRow> {
    rows.into_iter()
        .map(|(id, title, series_index_one)| BookLinkRow {
            id: BookId(id),
            title,
            series_index_one,
            is_read: read.binary_search(&id).is_ok(),
        })
        .collect()
}

pub(crate) fn book_links(
    conn: &mut SqliteConnection,
    read_column: Option<i32>,
) -> Result<BookLinks, CalibreError> {
    conn.transaction(|conn| {
        // Rows are read by column position, which is much faster than by
        // name, and without SQL functions: the values are put in order
        // here, on another thread while the links are read.
        let values = ENTITY_FIELDS
            .iter()
            .map(|&field| entity_values(conn, field, ""))
            .collect::<Result<Vec<_>, _>>()?;
        std::thread::scope(|scope| {
            let ordering = scope.spawn(move || {
                values
                    .into_iter()
                    .zip(ENTITY_FIELDS)
                    .map(|(values, field)| ordered(field, values))
                    .collect::<Vec<_>>()
            });
            let books: Vec<(i32, String, bool)> = diesel::dsl::sql::<(Integer, Text, Bool)>(
                "SELECT id, title, COALESCE(series_index = 1, 0) FROM books ORDER BY id",
            )
            .load(conn)?;
            let read = read_books(conn, read_column, "")?;
            let mut pairs = Vec::with_capacity(ENTITY_FIELDS.len());
            for field in ENTITY_FIELDS {
                let (_, _, link, column) = entity_table(field).expect("an entity field");
                let rows: Vec<(i32, i32)> = diesel::dsl::sql::<(Integer, Integer)>(&format!(
                    "SELECT book, {column} FROM {link}"
                ))
                .load(conn)?;
                pairs.push(rows);
            }
            let languages = language_rows(conn, "")?;
            let language_pairs: Vec<(i32, i32)> = diesel::dsl::sql::<(Integer, Integer)>(
                "SELECT book, lang_code FROM books_languages_link",
            )
            .load(conn)?;
            let formats: Vec<(i32, String)> =
                diesel::dsl::sql::<(Integer, Text)>("SELECT book, format FROM data").load(conn)?;
            let values = ordering.join().expect("ordering the values");
            let mut fields = values
                .into_iter()
                .zip(pairs)
                .map(|(values, pairs)| links_to(values, entity_id, pairs.into_iter()));
            let mut next = || fields.next().expect("one per entity field");
            Ok(BookLinks {
                books: book_rows(books, &read),
                has_read_column: read_column.is_some(),
                authors: next(),
                series: next(),
                tags: next(),
                publishers: next(),
                languages: language_links(languages, language_pairs),
                formats: format_links(formats),
            })
        })
    })
}

/// `ids` as SQL lists of at most 500, for `IN (...)`.
fn id_lists(ids: &[i32]) -> Vec<String> {
    ids.chunks(500)
        .map(|chunk| {
            chunk
                .iter()
                .map(i32::to_string)
                .collect::<Vec<_>>()
                .join(",")
        })
        .collect()
}

/// [`FieldLinks`] of the `(book, value)` rows read for some books: their
/// values, deduplicated, by id.
fn subset_links(rows: Vec<(i32, FieldValue)>) -> FieldLinks {
    let mut values: Vec<FieldValue> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for (_, value) in &rows {
        if seen.insert(value.id.clone()) {
            values.push(value.clone());
        }
    }
    values.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    links_to(
        values,
        |value| value.id.clone(),
        rows.into_iter().map(|(book, value)| (book, value.id)),
    )
}

pub(crate) fn book_links_for(
    conn: &mut SqliteConnection,
    read_column: Option<i32>,
    ids: &[BookId],
) -> Result<BookLinks, CalibreError> {
    let mut ids: Vec<i32> = ids.iter().map(|id| id.as_i32()).collect();
    ids.sort_unstable();
    ids.dedup();
    conn.transaction(|conn| {
        let mut books = Vec::new();
        let mut read = Vec::new();
        let mut entity_rows: Vec<Vec<(i32, FieldValue)>> = vec![Vec::new(); ENTITY_FIELDS.len()];
        let mut language_rows = Vec::new();
        let mut format_rows = Vec::new();
        for list in id_lists(&ids) {
            books.extend(
                diesel::dsl::sql::<(Integer, Text, Bool)>(&format!(
                    "SELECT id, title, COALESCE(series_index = 1, 0) FROM books \
                     WHERE id IN ({list}) ORDER BY id"
                ))
                .load::<(i32, String, bool)>(conn)?,
            );
            read.extend(read_books(
                conn,
                read_column,
                &format!("AND rc.book IN ({list})"),
            )?);
            for (at, field) in ENTITY_FIELDS.into_iter().enumerate() {
                let (table, sort, link, column) = entity_table(field).expect("an entity field");
                let rows: Vec<(i32, i32, String, String)> =
                    diesel::dsl::sql::<(Integer, Integer, Text, Text)>(&format!(
                        "SELECT l.book, v.id, v.name, {sort} FROM {link} l \
                         JOIN {table} v ON v.id = l.{column} WHERE l.book IN ({list})"
                    ))
                    .load(conn)?;
                entity_rows[at].extend(
                    rows.into_iter()
                        .map(|(book, id, name, sort)| (book, entity_value(id, name, sort))),
                );
            }
            let rows: Vec<(i32, String)> = diesel::dsl::sql::<(Integer, Text)>(&format!(
                "SELECT l.book, v.lang_code FROM books_languages_link l \
                 JOIN languages v ON v.id = l.lang_code WHERE l.book IN ({list})"
            ))
            .load(conn)?;
            language_rows.extend(
                rows.into_iter()
                    .map(|(book, code)| (book, code_value(code))),
            );
            let rows: Vec<(i32, String)> = diesel::dsl::sql::<(Integer, Text)>(&format!(
                "SELECT book, format FROM data WHERE book IN ({list})"
            ))
            .load(conn)?;
            format_rows.extend(
                rows.into_iter()
                    .map(|(book, format)| (book, code_value(format_code(&format)))),
            );
        }
        read.sort_unstable();
        let mut fields = entity_rows.into_iter().map(subset_links);
        let mut next = || fields.next().expect("one per entity field");
        Ok(BookLinks {
            books: book_rows(books, &read),
            has_read_column: read_column.is_some(),
            authors: next(),
            series: next(),
            tags: next(),
            publishers: next(),
            languages: subset_links(language_rows),
            formats: subset_links(format_rows),
        })
    })
}

pub(crate) fn field_values_by_id(
    conn: &mut SqliteConnection,
    field: BookListField,
    ids: &[i32],
) -> Result<Vec<FieldValue>, CalibreError> {
    let mut ids = ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    let mut values = Vec::new();
    for list in id_lists(&ids) {
        let filter = format!("WHERE v.id IN ({list})");
        match field {
            BookListField::Languages => values.extend(
                language_rows(conn, &filter)?
                    .into_iter()
                    .map(|(_, code)| code_value(code)),
            ),
            BookListField::Formats => {}
            _ => values.extend(entity_values(conn, field, &filter)?),
        }
    }
    Ok(ordered(field, values))
}

pub(crate) fn field_value_list(
    conn: &mut SqliteConnection,
    field: BookListField,
) -> Result<Vec<FieldValue>, CalibreError> {
    Ok(match field {
        BookListField::Languages => language_links(language_rows(conn, "")?, Vec::new()).values,
        BookListField::Formats => {
            let formats: Vec<(i32, String)> =
                diesel::dsl::sql::<(Integer, Text)>("SELECT book, format FROM data").load(conn)?;
            format_links(formats).values
        }
        _ => ordered(field, entity_values(conn, field, "")?),
    })
}

fn position(at: usize) -> u32 {
    u32::try_from(at).expect("fewer than 2^32 values")
}
