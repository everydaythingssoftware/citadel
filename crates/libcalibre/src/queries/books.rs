//! Book queries
//!
//! Provides functions to interact with `books` in the Calibre database.
//! All functions use type-safe IDs and accept a mutable SQLite connection.

use diesel::prelude::*;
use diesel::sql_types::{BigInt, Integer, Text};
use diesel::sqlite::Sqlite;
use diesel::{sql_query, QueryDsl, QueryableByName, RunQueryDsl, SqliteConnection};

use crate::library::{AuthorFacet, BookFacets, BookSequence, BookSortOrder, TagFacet, ValueFacet};
use crate::types::AuthorId;
use crate::{types::BookId, CalibreError};
use crate::{BookRow, NewBook, UpdateBookData};

// =============================================================================
// Core queries
// =============================================================================

pub(crate) fn get(
    conn: &mut SqliteConnection,
    book_id: BookId,
) -> Result<Option<BookRow>, CalibreError> {
    use crate::schema::books::dsl::*;

    books
        .filter(id.eq(book_id.as_i32()))
        .select(BookRow::as_select())
        .first(conn)
        .optional()
        .map_err(CalibreError::from)
}

pub(crate) fn all(conn: &mut SqliteConnection) -> Result<Vec<BookRow>, CalibreError> {
    use crate::schema::books::dsl::*;

    books
        .select(BookRow::as_select())
        .load(conn)
        .map_err(CalibreError::from)
}

pub(crate) fn get_by_ids(
    conn: &mut SqliteConnection,
    book_ids: Vec<BookId>,
) -> Result<Vec<BookRow>, CalibreError> {
    use crate::schema::books::dsl::*;

    let raw_ids: Vec<i32> = book_ids.iter().map(BookId::as_i32).collect();

    books
        .filter(id.eq_any(raw_ids))
        .select(BookRow::as_select())
        .load(conn)
        .map_err(CalibreError::from)
}

/// `(id, path)` for every book with a cover, without any hydration. Selects
/// only the `books` table — no authors/tags/series/files/read-state — so the
/// cover-thumbnail warm path can read each cover's folder cheaply. A NULL
/// `has_cover` is treated as false.
pub(crate) fn cover_sources(
    conn: &mut SqliteConnection,
) -> Result<Vec<(BookId, String)>, CalibreError> {
    use crate::schema::books::dsl::*;

    books
        .filter(has_cover.eq(true))
        .select((id, path))
        .load::<(i32, String)>(conn)
        .map(|rows| rows.into_iter().map(|(i, p)| (BookId(i), p)).collect())
        .map_err(CalibreError::from)
}

/// Like [`cover_sources`], but restricted to the given ids. Returns only the
/// ids that exist AND have a cover (NULL `has_cover` treated as false), so the
/// caller's per-id `has_cover` filter is preserved.
pub(crate) fn cover_sources_for(
    conn: &mut SqliteConnection,
    book_ids: &[BookId],
) -> Result<Vec<(BookId, String)>, CalibreError> {
    use crate::schema::books::dsl::*;

    let raw_ids: Vec<i32> = book_ids.iter().map(BookId::as_i32).collect();

    books
        .filter(id.eq_any(raw_ids))
        .filter(has_cover.eq(true))
        .select((id, path))
        .load::<(i32, String)>(conn)
        .map(|rows| rows.into_iter().map(|(i, p)| (BookId(i), p)).collect())
        .map_err(CalibreError::from)
}

// =============================================================================
// Paged, sorted, filtered queries
// =============================================================================

/// Filters shared by the paged id query, its COUNT twin and the facet counts.
/// All of them build their WHERE clause from [`FilterSql`] so the page, the
/// total and the facets cannot drift.
#[derive(Clone, Copy)]
pub(crate) struct BookPageFilters<'a> {
    /// Case-insensitive substring match (LIKE wildcards escaped) across the
    /// book title, linked author names, and linked series names. The case
    /// folding is the Unicode simple case folding ([`crate::casefold::fold`]).
    /// Accents stay significant, except that "ё" matches "е".
    pub text: Option<&'a str>,
    pub author_id: Option<AuthorId>,
    pub series_id: Option<i32>,
    pub tag_id: Option<i32>,
    pub publisher_id: Option<i32>,
    /// `(custom column id, value id)`: only books linked to that value.
    pub custom_value: Option<(i32, i32)>,
    /// A `languages.lang_code`: only books linked to that language.
    pub language: Option<&'a str>,
    /// A `data.format`, compared case-insensitively: only books with a file
    /// in that format.
    pub format: Option<&'a str>,
    pub sequence: Option<BookSequence>,
    /// Id of the read-state bool custom column, if it exists.
    pub read_column: Option<i32>,
    /// Only books marked read. Matches nothing without a read column.
    pub only_read: bool,
    /// Only books not marked read. Matches everything without a read column.
    pub only_unread: bool,
}

impl BookPageFilters<'_> {
    /// No filters: every book.
    pub(crate) fn all() -> Self {
        Self {
            text: None,
            author_id: None,
            series_id: None,
            tag_id: None,
            publisher_id: None,
            custom_value: None,
            language: None,
            format: None,
            sequence: None,
            read_column: None,
            only_read: false,
            only_unread: false,
        }
    }
}

#[derive(QueryableByName)]
struct IdRow {
    #[diesel(sql_type = Integer)]
    id: i32,
}

#[derive(QueryableByName)]
struct CountRow {
    #[diesel(sql_type = BigInt)]
    total: i64,
}

#[derive(QueryableByName)]
struct SplitCountRow {
    #[diesel(sql_type = BigInt)]
    total: i64,
    #[diesel(sql_type = BigInt)]
    matched: i64,
    #[diesel(sql_type = BigInt)]
    first: i64,
}

#[derive(QueryableByName)]
struct ValueCountRow {
    #[diesel(sql_type = Text)]
    value: String,
    #[diesel(sql_type = BigInt)]
    count: i64,
}

#[derive(QueryableByName)]
struct EntityCountRow {
    #[diesel(sql_type = Integer)]
    id: i32,
    #[diesel(sql_type = Text)]
    name: String,
    #[diesel(sql_type = BigInt)]
    count: i64,
}

#[derive(QueryableByName)]
pub(crate) struct AcquisitionCandidate {
    #[diesel(sql_type = Integer)]
    pub book_id: i32,
    #[diesel(sql_type = Text)]
    pub book_path: String,
    #[diesel(sql_type = Text)]
    pub format: String,
    #[diesel(sql_type = Text)]
    pub name: String,
}

/// The `LIKE` pattern for a substring search: `text` folded by
/// [`crate::casefold::fold`], to compare with a `casefold(...)` column, with
/// its LIKE wildcards escaped.
fn like_pattern(text: &str) -> String {
    let escaped = crate::casefold::fold(text)
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

/// A WHERE clause over `books` plus the text values its `?` placeholders
/// take, in order. Integer filters are interpolated; text is always bound.
struct FilterSql {
    sql: String,
    binds: Vec<String>,
}

impl FilterSql {
    fn new(filters: &BookPageFilters) -> Self {
        let mut clauses: Vec<String> = vec!["1=1".to_string()];
        let mut binds: Vec<String> = Vec::new();

        if let Some(text) = filters.text {
            clauses.push(
                "(casefold(books.title) LIKE ? ESCAPE '\\' \
                  OR EXISTS (SELECT 1 FROM books_authors_link bal \
                             JOIN authors a ON a.id = bal.author \
                             WHERE bal.book = books.id AND casefold(a.name) LIKE ? ESCAPE '\\') \
                  OR EXISTS (SELECT 1 FROM books_series_link bsl \
                             JOIN series s ON s.id = bsl.series \
                             WHERE bsl.book = books.id AND casefold(s.name) LIKE ? ESCAPE '\\'))"
                    .to_string(),
            );
            let pattern = like_pattern(text);
            binds.extend([pattern.clone(), pattern.clone(), pattern]);
        }

        if let Some(author_id) = filters.author_id {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_authors_link bal2 \
                 WHERE bal2.book = books.id AND bal2.author = {})",
                author_id.as_i32()
            ));
        }

        if let Some(series_id) = filters.series_id {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_series_link bsl2 \
                 WHERE bsl2.book = books.id AND bsl2.series = {series_id})"
            ));
        }

        if let Some(tag_id) = filters.tag_id {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_tags_link btl2 \
                 WHERE btl2.book = books.id AND btl2.tag = {tag_id})"
            ));
        }

        if let Some(publisher_id) = filters.publisher_id {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_publishers_link bpl2 \
                 WHERE bpl2.book = books.id AND bpl2.publisher = {publisher_id})"
            ));
        }

        if let Some((column_id, value_id)) = filters.custom_value {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_custom_column_{column_id}_link cvl \
                 WHERE cvl.book = books.id AND cvl.value = {value_id})"
            ));
        }

        if let Some(language) = filters.language {
            clauses.push(
                "EXISTS (SELECT 1 FROM books_languages_link bll2 \
                 JOIN languages l2 ON l2.id = bll2.lang_code \
                 WHERE bll2.book = books.id AND l2.lang_code = ?)"
                    .to_string(),
            );
            binds.push(language.to_string());
        }

        if let Some(format) = filters.format {
            clauses.push(
                "EXISTS (SELECT 1 FROM data d2 \
                 WHERE d2.book = books.id AND upper(d2.format) = ?)"
                    .to_string(),
            );
            binds.push(format.to_ascii_uppercase());
        }

        if let Some(sequence) = filters.sequence {
            clauses.push(match sequence {
                BookSequence::FirstInSeries => {
                    format!("({IN_SERIES_SQL} AND {FIRST_IN_SERIES_SQL})")
                }
                BookSequence::InSeries => IN_SERIES_SQL.to_string(),
                BookSequence::Standalone => format!("NOT {IN_SERIES_SQL}"),
            });
        }

        if filters.only_read {
            clauses.push(match filters.read_column {
                Some(n) => is_read_sql(n),
                None => "0=1".to_string(),
            });
        }

        if filters.only_unread {
            if let Some(n) = filters.read_column {
                clauses.push(format!("NOT {}", is_read_sql(n)));
            }
        }

        Self {
            sql: clauses.join(" AND "),
            binds,
        }
    }

    fn load<T>(&self, conn: &mut SqliteConnection, sql: String) -> Result<Vec<T>, CalibreError>
    where
        T: QueryableByName<Sqlite> + 'static,
    {
        let mut query = sql_query(sql).into_boxed::<Sqlite>();
        for value in &self.binds {
            query = query.bind::<Text, _>(value.clone());
        }
        query.load(conn).map_err(CalibreError::from)
    }
}

const IN_SERIES_SQL: &str =
    "EXISTS (SELECT 1 FROM books_series_link bsl3 WHERE bsl3.book = books.id)";

/// Book one of its series. A prequel numbered 0 or 0.5 is not the start.
const FIRST_IN_SERIES_SQL: &str = "books.series_index = 1";

fn is_read_sql(read_column: i32) -> String {
    format!(
        "EXISTS (SELECT 1 FROM custom_column_{read_column} rc \
         WHERE rc.book = books.id AND rc.value != 0)"
    )
}

/// ORDER BY clause for [`query_page`]. Uses Calibre's precomputed sort
/// columns (`books.sort` for titles, the primary linked author's
/// `authors.sort` for authors) in the Unicode order, with `books.id` as a
/// stable tiebreak.
fn order_by_sql(sort: BookSortOrder) -> String {
    const TITLE_SORT: &str = "collation_key(books.sort)";
    const AUTHOR_SORT: &str = "collation_key((SELECT a.sort FROM books_authors_link bal \
         JOIN authors a ON a.id = bal.author \
         WHERE bal.book = books.id ORDER BY bal.id LIMIT 1))";

    match sort {
        BookSortOrder::TitleAsc => format!("{TITLE_SORT} ASC, books.id ASC"),
        BookSortOrder::TitleDesc => format!("{TITLE_SORT} DESC, books.id DESC"),
        BookSortOrder::AuthorAsc => format!("{AUTHOR_SORT} ASC, books.id ASC"),
        BookSortOrder::AuthorDesc => format!("{AUTHOR_SORT} DESC, books.id DESC"),
        BookSortOrder::AddedDesc => "books.timestamp DESC, books.id DESC".to_string(),
        BookSortOrder::AddedAsc => "books.timestamp ASC, books.id ASC".to_string(),
        BookSortOrder::UpdatedDesc => "books.last_modified DESC, books.id DESC".to_string(),
        BookSortOrder::SeriesIndexAsc => format!(
            "books.series_index IS NULL ASC, books.series_index ASC, {TITLE_SORT} ASC, books.id ASC"
        ),
    }
}

/// One page of matching book ids, in sorted order. `limit: None` returns all
/// matches (after `offset`).
pub(crate) fn query_page(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    sort: BookSortOrder,
    limit: Option<i64>,
    offset: i64,
) -> Result<Vec<BookId>, CalibreError> {
    let filter = FilterSql::new(filters);
    let order_sql = order_by_sql(sort);
    // SQLite treats a negative LIMIT as "no limit"; OFFSET still applies.
    let limit = limit.map(|l| l.max(0)).unwrap_or(-1);
    let offset = offset.max(0);

    let sql = format!(
        "SELECT books.id FROM books WHERE {} \
         ORDER BY {order_sql} LIMIT {limit} OFFSET {offset}",
        filter.sql
    );

    let rows: Vec<IdRow> = filter.load(conn, sql)?;
    Ok(rows.into_iter().map(|row| BookId(row.id)).collect())
}

/// COUNT over the same WHERE as [`query_page`], ignoring limit/offset.
pub(crate) fn query_count(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
) -> Result<u64, CalibreError> {
    let filter = FilterSql::new(filters);
    let sql = format!("SELECT COUNT(*) AS total FROM books WHERE {}", filter.sql);
    let rows: Vec<CountRow> = filter.load(conn, sql)?;
    Ok(rows.first().map(|row| count(row.total)).unwrap_or(0))
}

/// SQLite COUNT is non-negative, so the conversion is total in practice; a
/// nonsensical negative maps to 0.
fn count(value: i64) -> u64 {
    u64::try_from(value).unwrap_or(0)
}

/// How many tags and authors [`query_facets`] lists.
const TOP_FACETS: i64 = 8;

/// Facet counts over the books `filters` match. Each dimension is counted
/// with its own filter left out, so choosing one value doesn't hide the
/// others.
pub(crate) fn query_facets(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
) -> Result<BookFacets, CalibreError> {
    let total = query_count(conn, filters)?;

    let unread_filters = BookPageFilters {
        only_read: false,
        only_unread: false,
        ..*filters
    };
    let (unfiltered, read) = match filters.read_column {
        Some(n) => {
            let (all, read, _) = split_count(conn, &unread_filters, &is_read_sql(n), "1")?;
            (all, read)
        }
        None => (query_count(conn, &unread_filters)?, 0),
    };

    let (in_series_total, in_series, first_in_series) = split_count(
        conn,
        &BookPageFilters {
            sequence: None,
            ..*filters
        },
        IN_SERIES_SQL,
        FIRST_IN_SERIES_SQL,
    )?;

    let languages = value_counts(
        conn,
        &BookPageFilters {
            language: None,
            ..*filters
        },
        "fl.lang_code",
        "JOIN books_languages_link fll ON fll.book = books.id \
         JOIN languages fl ON fl.id = fll.lang_code",
    )?;

    let formats = value_counts(
        conn,
        &BookPageFilters {
            format: None,
            ..*filters
        },
        "upper(fd.format)",
        "JOIN data fd ON fd.book = books.id",
    )?;

    let tags = entity_counts(
        conn,
        &BookPageFilters {
            tag_id: None,
            ..*filters
        },
        "JOIN books_tags_link ftl ON ftl.book = books.id JOIN tags fe ON fe.id = ftl.tag",
    )?
    .into_iter()
    .map(|row| TagFacet {
        id: row.id,
        name: row.name,
        book_count: count(row.count),
    })
    .collect();

    let authors = entity_counts(
        conn,
        &BookPageFilters {
            author_id: None,
            ..*filters
        },
        "JOIN books_authors_link fal ON fal.book = books.id \
         JOIN authors fe ON fe.id = fal.author",
    )?
    .into_iter()
    .map(|row| AuthorFacet {
        id: AuthorId(row.id),
        name: row.name,
        book_count: count(row.count),
    })
    .collect();

    Ok(BookFacets {
        total,
        has_read_column: filters.read_column.is_some(),
        read,
        unread: unfiltered.saturating_sub(read),
        first_in_series,
        in_series,
        standalone: in_series_total.saturating_sub(in_series),
        languages,
        formats,
        tags,
        authors,
    })
}

/// `(matching books, how many of them match predicate, how many of those
/// also match and_also)`.
fn split_count(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    predicate: &str,
    and_also: &str,
) -> Result<(u64, u64, u64), CalibreError> {
    let filter = FilterSql::new(filters);
    let sql = format!(
        "SELECT COUNT(*) AS total, \
         COALESCE(SUM(matched), 0) AS matched, \
         COALESCE(SUM(matched AND first), 0) AS first \
         FROM (SELECT {predicate} AS matched, ({and_also}) AS first \
               FROM books WHERE {})",
        filter.sql
    );
    let rows: Vec<SplitCountRow> = filter.load(conn, sql)?;
    Ok(rows
        .first()
        .map(|row| (count(row.total), count(row.matched), count(row.first)))
        .unwrap_or((0, 0, 0)))
}

fn value_counts(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    value_sql: &str,
    joins: &str,
) -> Result<Vec<ValueFacet>, CalibreError> {
    let filter = FilterSql::new(filters);
    let sql = format!(
        "SELECT {value_sql} AS value, COUNT(DISTINCT books.id) AS count \
         FROM books {joins} WHERE {} \
         GROUP BY {value_sql} ORDER BY count DESC, value ASC",
        filter.sql
    );
    let rows: Vec<ValueCountRow> = filter.load(conn, sql)?;
    Ok(rows
        .into_iter()
        .map(|row| ValueFacet {
            value: row.value,
            book_count: count(row.count),
        })
        .collect())
}

/// The [`TOP_FACETS`] entities (aliased `fe`, with `id` and `name`) linked to
/// the most matching books, ties broken by name in the Unicode order.
fn entity_counts(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    joins: &str,
) -> Result<Vec<EntityCountRow>, CalibreError> {
    let filter = FilterSql::new(filters);
    let sql = format!(
        "SELECT fe.id AS id, fe.name AS name, COUNT(DISTINCT books.id) AS count \
         FROM books {joins} WHERE {} \
         GROUP BY fe.id ORDER BY count DESC, collation_key(fe.name), fe.name, fe.id \
         LIMIT {TOP_FACETS}",
        filter.sql
    );
    filter.load(conn, sql)
}

pub(crate) fn create(conn: &mut SqliteConnection, book: NewBook) -> Result<BookRow, CalibreError> {
    use crate::schema::books::dsl::*;

    diesel::insert_into(books)
        .values(book)
        .returning(BookRow::as_returning())
        .get_result(conn)
        .map_err(CalibreError::from)
}

pub(crate) fn update(
    conn: &mut SqliteConnection,
    book_id: BookId,
    update: UpdateBookData,
) -> Result<usize, CalibreError> {
    use crate::schema::books::dsl::*;

    diesel::update(books.filter(id.eq(book_id.as_i32())))
        .set(update)
        .execute(conn)
        .map_err(CalibreError::from)
}

pub(crate) fn touch(conn: &mut SqliteConnection, book_id: BookId) -> Result<usize, CalibreError> {
    let touched = bump_last_modified(conn, book_id)?;
    mark_dirty(conn, &[book_id])?;
    Ok(touched)
}

/// Queues books for Calibre's `metadata.opf` backup: Calibre rewrites the
/// file of each book in `metadata_dirtied`, then removes it from the queue.
pub(crate) fn mark_dirty(
    conn: &mut SqliteConnection,
    book_ids: &[BookId],
) -> Result<(), CalibreError> {
    for book_id in book_ids {
        diesel::sql_query("INSERT OR IGNORE INTO metadata_dirtied (book) VALUES (?)")
            .bind::<diesel::sql_types::Integer, _>(book_id.as_i32())
            .execute(conn)?;
    }
    Ok(())
}

fn bump_last_modified(conn: &mut SqliteConnection, book_id: BookId) -> Result<usize, CalibreError> {
    use crate::schema::books::dsl::{books, id, last_modified};

    let previous = books
        .filter(id.eq(book_id.as_i32()))
        .select(last_modified)
        .first::<chrono::NaiveDateTime>(conn)?;
    let updated_at = std::cmp::max(
        chrono::Utc::now().naive_utc(),
        previous + chrono::TimeDelta::microseconds(1),
    );
    diesel::update(books.filter(id.eq(book_id.as_i32())))
        .set(last_modified.eq(updated_at))
        .execute(conn)
        .map_err(CalibreError::from)
}

pub(crate) fn touch_many(
    conn: &mut SqliteConnection,
    book_ids: &[BookId],
) -> Result<usize, CalibreError> {
    use crate::schema::books::dsl::{books, id, last_modified};

    if book_ids.is_empty() {
        return Ok(0);
    }
    let previous = books
        .filter(id.eq_any(book_ids.iter().map(|book_id| book_id.as_i32())))
        .select(diesel::dsl::max(last_modified))
        .first::<Option<chrono::NaiveDateTime>>(conn)?;
    let updated_at = previous
        .map(|previous| {
            std::cmp::max(
                chrono::Utc::now().naive_utc(),
                previous + chrono::TimeDelta::microseconds(1),
            )
        })
        .unwrap_or_else(|| chrono::Utc::now().naive_utc());
    let ids = book_ids.iter().map(|book_id| book_id.as_i32());
    let touched = diesel::update(books.filter(id.eq_any(ids)))
        .set(last_modified.eq(updated_at))
        .execute(conn)?;
    mark_dirty(conn, book_ids)?;
    Ok(touched)
}

pub(crate) fn touch_catalog(conn: &mut SqliteConnection) -> Result<usize, CalibreError> {
    use crate::schema::books::dsl::{books, id};

    match books
        .select(id)
        .order(id.asc())
        .first::<i32>(conn)
        .optional()?
    {
        Some(book_id) => bump_last_modified(conn, BookId(book_id)),
        None => Ok(0),
    }
}

pub(crate) fn delete(conn: &mut SqliteConnection, book_id: BookId) -> Result<bool, CalibreError> {
    use crate::schema::books::dsl::*;

    diesel::delete(books.filter(id.eq(book_id.as_i32())))
        .execute(conn)
        .map_err(CalibreError::from)
        .map(|affected_rows| affected_rows > 0)
}

// =============================================================================
// Relationships
// =============================================================================

pub(crate) fn find_authors(
    conn: &mut SqliteConnection,
    book_id: BookId,
) -> Result<Vec<AuthorId>, CalibreError> {
    use crate::schema::books_authors_link::dsl::*;

    let author_ids: Vec<AuthorId> = books_authors_link
        .filter(book.eq(book_id.as_i32()))
        .select(author)
        .load(conn)
        .map(|ids: Vec<i32>| ids.into_iter().map(AuthorId).collect())
        .map_err(CalibreError::from)?;

    Ok(author_ids)
}

pub(crate) fn acquisition_candidates(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    sort: BookSortOrder,
) -> Result<Vec<AcquisitionCandidate>, CalibreError> {
    let filter = FilterSql::new(filters);
    let order_sql = order_by_sql(sort);
    let sql = format!(
        "SELECT books.id AS book_id, books.path AS book_path, \
         data.format AS format, data.name AS name \
         FROM books JOIN data ON data.book = books.id \
         WHERE {} ORDER BY {order_sql}, data.id ASC",
        filter.sql
    );
    filter.load(conn, sql)
}
