//! Book queries
//!
//! Provides functions to interact with `books` in the Calibre database.
//! All functions use type-safe IDs and accept a mutable SQLite connection.

use diesel::prelude::*;
use diesel::sql_types::{BigInt, Integer, Nullable, Text};
use diesel::sqlite::Sqlite;
use diesel::{
    sql_query, OptionalExtension, QueryDsl, QueryableByName, RunQueryDsl, SqliteConnection,
};

use crate::book_links::FieldValue;
use crate::library::{
    AuthorFacet, BookCursor, BookFacets, BookListField, BookSequence, BookSortOrder, TagFacet,
    ValueFacet,
};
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

/// A book rule's filters, mirroring [`crate::library::BookRules`].
#[derive(Clone)]
pub(crate) enum PageRules<'a> {
    Query(Box<BookPageFilters<'a>>),
    All(Vec<PageRules<'a>>),
    Any(Vec<PageRules<'a>>),
}

/// Filters shared by the paged id query, its COUNT twin and the facet counts.
/// All of them build their WHERE clause from [`FilterSql`] so the page, the
/// total and the facets cannot drift.
#[derive(Clone)]
pub(crate) struct BookPageFilters<'a> {
    /// Case-insensitive substring match (LIKE wildcards escaped) across the
    /// book title, linked author names, and linked series names. The case
    /// folding is the Unicode simple case folding ([`crate::casefold::fold`]).
    /// Accents stay significant, except that "ё" matches "е".
    pub text: Option<&'a str>,
    /// Each list keeps only the books linked to every one of its values.
    pub author_ids: Vec<AuthorId>,
    pub series_ids: Vec<i32>,
    pub tag_ids: Vec<i32>,
    pub publisher_ids: Vec<i32>,
    /// `(custom column id, value id)`: only books linked to each value.
    pub custom_values: Vec<(i32, i32)>,
    /// `languages.lang_code`s: only books linked to each language.
    pub languages: Vec<&'a str>,
    /// `data.format`s, compared case-insensitively: only books with a file
    /// in each format.
    pub formats: Vec<&'a str>,
    /// Each excluded list keeps only the books linked to none of its values.
    pub excluded_author_ids: Vec<AuthorId>,
    pub excluded_series_ids: Vec<i32>,
    pub excluded_tag_ids: Vec<i32>,
    pub excluded_publisher_ids: Vec<i32>,
    pub excluded_languages: Vec<&'a str>,
    pub excluded_formats: Vec<&'a str>,
    /// Books matched whatever the filters above say, unless excluded.
    pub include_book_ids: Vec<BookId>,
    /// Books never matched.
    pub exclude_book_ids: Vec<BookId>,
    /// Only the books in `include_book_ids` (none when empty), narrowed by
    /// the other filters; included books are not matched alongside them.
    pub only_included: bool,
    /// Lists above whose values combine by ANY rather than ALL.
    pub match_any: Vec<BookListField>,
    /// Fields with no value, each one more value of its list.
    pub empty_fields: Vec<BookListField>,
    /// Fields with at least one value.
    pub excluded_empty_fields: Vec<BookListField>,
    pub sequence: Option<BookSequence>,
    /// Id of the read-state bool custom column, if it exists.
    pub read_column: Option<i32>,
    /// Only books marked read. Matches nothing without a read column.
    pub only_read: bool,
    /// Only books not marked read. Matches everything without a read column.
    pub only_unread: bool,
    /// Only the books these filters also match, their own book lists
    /// included.
    pub narrow: Option<Box<BookPageFilters<'a>>>,
    /// Extra rules joined to this query's filters, before included books
    /// are OR-ed in.
    pub rules: Option<PageRules<'a>>,
    /// Matches no book: a rule leaf whose custom column is missing.
    pub matches_nothing: bool,
}

impl<'a> BookPageFilters<'a> {
    /// No filters: every book.
    pub(crate) fn all() -> Self {
        Self {
            text: None,
            author_ids: Vec::new(),
            series_ids: Vec::new(),
            tag_ids: Vec::new(),
            publisher_ids: Vec::new(),
            custom_values: Vec::new(),
            languages: Vec::new(),
            formats: Vec::new(),
            excluded_author_ids: Vec::new(),
            excluded_series_ids: Vec::new(),
            excluded_tag_ids: Vec::new(),
            excluded_publisher_ids: Vec::new(),
            excluded_languages: Vec::new(),
            excluded_formats: Vec::new(),
            include_book_ids: Vec::new(),
            exclude_book_ids: Vec::new(),
            only_included: false,
            match_any: Vec::new(),
            empty_fields: Vec::new(),
            excluded_empty_fields: Vec::new(),
            sequence: None,
            read_column: None,
            only_read: false,
            only_unread: false,
            narrow: None,
            rules: None,
            matches_nothing: false,
        }
    }

    /// Filters matching no book.
    pub(crate) fn nothing() -> Self {
        Self {
            matches_nothing: true,
            ..Self::all()
        }
    }

    /// The same filters with `change` made to them and to every narrowing
    /// filter: a facet counted with its own choice left out leaves it out
    /// everywhere. Rule leaves at the top level of an all have their own
    /// choice left out too; a condition inside an any is counted as is.
    fn everywhere(&self, change: &impl Fn(&mut BookPageFilters<'a>)) -> Self {
        let mut filters = self.clone();
        change(&mut filters);
        filters.narrow = self
            .narrow
            .as_ref()
            .map(|narrow| Box::new(narrow.everywhere(change)));
        filters.rules = self.rules.as_ref().map(|rules| rules.everywhere(change));
        filters
    }
}

impl<'a> PageRules<'a> {
    fn everywhere(&self, change: &impl Fn(&mut BookPageFilters<'a>)) -> Self {
        match self {
            PageRules::Query(query) => PageRules::Query(Box::new(query.everywhere(change))),
            PageRules::All(children) => PageRules::All(
                children
                    .iter()
                    .map(|child| child.everywhere_top_level(change))
                    .collect(),
            ),
            PageRules::Any(children) => {
                PageRules::Any(children.iter().map(PageRules::everywhere_as_is).collect())
            }
        }
    }

    /// A direct condition of an all: its own facet choice may be left out.
    fn everywhere_top_level(&self, change: &impl Fn(&mut BookPageFilters<'a>)) -> Self {
        match self {
            PageRules::Query(query) => PageRules::Query(Box::new(query.everywhere(change))),
            other => other.everywhere_as_is(),
        }
    }

    /// Inside an any or a nested group: the change does not apply.
    fn everywhere_as_is(&self) -> Self {
        match self {
            PageRules::Query(query) => PageRules::Query(query.clone()),
            PageRules::All(children) => {
                PageRules::All(children.iter().map(Self::everywhere_as_is).collect())
            }
            PageRules::Any(children) => {
                PageRules::Any(children.iter().map(Self::everywhere_as_is).collect())
            }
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
    format!("%{}%", escape_like(&crate::casefold::fold(text)))
}

/// A WHERE clause over `books` plus the text values its `?` placeholders
/// take, in order. Integer filters are interpolated; text is always bound.
struct FilterSql {
    sql: String,
    binds: Vec<String>,
}

impl FilterSql {
    fn new(filters: &BookPageFilters) -> Self {
        let id_list = |ids: &[BookId]| {
            ids.iter()
                .map(|id| id.as_i32().to_string())
                .collect::<Vec<_>>()
                .join(", ")
        };
        let mut clauses: Vec<String> = if filters.only_included {
            if filters.include_book_ids.is_empty() {
                vec!["0=1".to_string()]
            } else {
                vec![format!(
                    "books.id IN ({})",
                    id_list(&filters.include_book_ids)
                )]
            }
        } else {
            vec!["1=1".to_string()]
        };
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

        let ints = |ids: &[i32]| ids.iter().copied().map(SqlValue::Int).collect::<Vec<_>>();
        let texts = |values: &[&str], upper: bool| {
            values
                .iter()
                .map(|value| {
                    SqlValue::Text(if upper {
                        value.to_ascii_uppercase()
                    } else {
                        value.to_string()
                    })
                })
                .collect::<Vec<_>>()
        };
        let author_ids = |ids: &[AuthorId]| {
            ids.iter()
                .map(|id| SqlValue::Int(id.as_i32()))
                .collect::<Vec<_>>()
        };
        let list =
            |field: BookListField, included: Vec<SqlValue>, excluded: Vec<SqlValue>| ListSql {
                link: list_link(field),
                any_value: any_value_sql(field),
                included,
                excluded,
                match_any: filters.match_any.contains(&field),
                empty: filters.empty_fields.contains(&field),
                not_empty: filters.excluded_empty_fields.contains(&field),
            };
        let lists = [
            list(
                BookListField::Authors,
                author_ids(&filters.author_ids),
                author_ids(&filters.excluded_author_ids),
            ),
            list(
                BookListField::Series,
                ints(&filters.series_ids),
                ints(&filters.excluded_series_ids),
            ),
            list(
                BookListField::Tags,
                ints(&filters.tag_ids),
                ints(&filters.excluded_tag_ids),
            ),
            list(
                BookListField::Publishers,
                ints(&filters.publisher_ids),
                ints(&filters.excluded_publisher_ids),
            ),
        ];
        for list in &lists {
            push_list(&mut clauses, &mut binds, list);
        }

        for (column_id, value_id) in &filters.custom_values {
            clauses.push(format!(
                "EXISTS (SELECT 1 FROM books_custom_column_{column_id}_link cvl \
                 WHERE cvl.book = books.id AND cvl.value = {value_id})"
            ));
        }

        push_list(
            &mut clauses,
            &mut binds,
            &list(
                BookListField::Languages,
                texts(&filters.languages, false),
                texts(&filters.excluded_languages, false),
            ),
        );
        push_list(
            &mut clauses,
            &mut binds,
            &list(
                BookListField::Formats,
                texts(&filters.formats, true),
                texts(&filters.excluded_formats, true),
            ),
        );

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

        if filters.matches_nothing {
            clauses.push("0=1".to_string());
        }

        if let Some(rules) = &filters.rules {
            clauses.push(rules_sql(rules, &mut binds));
        }

        let mut sql = clauses.join(" AND ");
        if !filters.only_included && !filters.include_book_ids.is_empty() {
            sql = format!(
                "(({sql}) OR books.id IN ({}))",
                id_list(&filters.include_book_ids)
            );
        }
        if !filters.exclude_book_ids.is_empty() {
            sql = format!(
                "({sql}) AND books.id NOT IN ({})",
                id_list(&filters.exclude_book_ids)
            );
        }
        if let Some(narrow) = &filters.narrow {
            let narrow = FilterSql::new(narrow);
            sql = format!("({sql}) AND ({})", narrow.sql);
            binds.extend(narrow.binds);
        }

        Self { sql, binds }
    }

    fn load<T>(&self, conn: &mut SqliteConnection, sql: String) -> Result<Vec<T>, CalibreError>
    where
        T: QueryableByName<Sqlite> + 'static,
    {
        self.load_with(conn, sql, &[])
    }

    /// Like [`FilterSql::load`], binding `after` once the filter's own
    /// values are bound: for placeholders that follow the WHERE clause.
    fn load_with<T>(
        &self,
        conn: &mut SqliteConnection,
        sql: String,
        after: &[String],
    ) -> Result<Vec<T>, CalibreError>
    where
        T: QueryableByName<Sqlite> + 'static,
    {
        let mut query = sql_query(sql).into_boxed::<Sqlite>();
        for value in self.binds.iter().chain(after) {
            query = query.bind::<Text, _>(value.clone());
        }
        query.load(conn).map_err(CalibreError::from)
    }
}

/// The WHERE clause for one rule node. Empty All and Any match everything.
fn rules_sql(rules: &PageRules, binds: &mut Vec<String>) -> String {
    match rules {
        PageRules::Query(query) => {
            let filter = FilterSql::new(query);
            binds.extend(filter.binds);
            format!("({})", filter.sql)
        }
        PageRules::All(children) => join_rules(children, " AND ", binds),
        PageRules::Any(children) => join_rules(children, " OR ", binds),
    }
}

fn join_rules(children: &[PageRules], operator: &str, binds: &mut Vec<String>) -> String {
    if children.is_empty() {
        return "1=1".to_string();
    }
    let clauses: Vec<String> = children
        .iter()
        .map(|child| format!("({})", rules_sql(child, binds)))
        .collect();
    format!("({})", clauses.join(operator))
}

/// A value a list filter compares: ids are interpolated, text is bound.
enum SqlValue {
    Int(i32),
    Text(String),
}

/// The start of a subquery for a book's links, ending in the compared
/// column, so `{link} IN (...)` completes it.
const AUTHOR_LINK: &str =
    "SELECT 1 FROM books_authors_link bal2 WHERE bal2.book = books.id AND bal2.author";
const SERIES_LINK: &str =
    "SELECT 1 FROM books_series_link bsl2 WHERE bsl2.book = books.id AND bsl2.series";
const TAG_LINK: &str = "SELECT 1 FROM books_tags_link btl2 WHERE btl2.book = books.id AND btl2.tag";
const PUBLISHER_LINK: &str =
    "SELECT 1 FROM books_publishers_link bpl2 WHERE bpl2.book = books.id AND bpl2.publisher";
const LANGUAGE_LINK: &str = "SELECT 1 FROM books_languages_link bll2 \
     JOIN languages l2 ON l2.id = bll2.lang_code \
     WHERE bll2.book = books.id AND l2.lang_code";
const FORMAT_LINK: &str = "SELECT 1 FROM data d2 WHERE d2.book = books.id AND upper(d2.format)";

/// `values` as an SQL list, binding the text ones.
fn sql_list(values: &[SqlValue], binds: &mut Vec<String>) -> String {
    values
        .iter()
        .map(|value| match value {
            SqlValue::Int(id) => id.to_string(),
            SqlValue::Text(text) => {
                binds.push(text.clone());
                "?".to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn list_link(field: BookListField) -> &'static str {
    match field {
        BookListField::Authors => AUTHOR_LINK,
        BookListField::Series => SERIES_LINK,
        BookListField::Tags => TAG_LINK,
        BookListField::Publishers => PUBLISHER_LINK,
        BookListField::Languages => LANGUAGE_LINK,
        BookListField::Formats => FORMAT_LINK,
    }
}

/// A subquery for any link of the book to a value of `field` that exists.
fn any_value_sql(field: BookListField) -> &'static str {
    match field {
        BookListField::Authors => {
            "SELECT 1 FROM books_authors_link bal4 JOIN authors a4 ON a4.id = bal4.author \
             WHERE bal4.book = books.id"
        }
        BookListField::Series => {
            "SELECT 1 FROM books_series_link bsl4 JOIN series s4 ON s4.id = bsl4.series \
             WHERE bsl4.book = books.id"
        }
        BookListField::Tags => {
            "SELECT 1 FROM books_tags_link btl4 JOIN tags t4 ON t4.id = btl4.tag \
             WHERE btl4.book = books.id"
        }
        BookListField::Publishers => {
            "SELECT 1 FROM books_publishers_link bpl4 \
             JOIN publishers p4 ON p4.id = bpl4.publisher WHERE bpl4.book = books.id"
        }
        BookListField::Languages => {
            "SELECT 1 FROM books_languages_link bll4 JOIN languages l4 ON l4.id = bll4.lang_code \
             WHERE bll4.book = books.id"
        }
        BookListField::Formats => "SELECT 1 FROM data d4 WHERE d4.book = books.id",
    }
}

/// One list filter: its values and how they combine.
struct ListSql {
    link: &'static str,
    any_value: &'static str,
    included: Vec<SqlValue>,
    excluded: Vec<SqlValue>,
    match_any: bool,
    /// No value counts as one more included value.
    empty: bool,
    /// Books with no value are left out.
    not_empty: bool,
}

/// One list filter's clauses: a book linked to every included value (or
/// any, with `match_any`), and to none of the excluded ones. Having no
/// value is one more included value when `empty`.
fn push_list(clauses: &mut Vec<String>, binds: &mut Vec<String>, list: &ListSql) {
    let link = list.link;
    let empty = format!("NOT EXISTS ({})", list.any_value);
    if list.match_any && !list.included.is_empty() {
        let linked = format!("EXISTS ({link} IN ({}))", sql_list(&list.included, binds));
        clauses.push(if list.empty {
            format!("({linked} OR {empty})")
        } else {
            linked
        });
    } else {
        for value in &list.included {
            clauses.push(format!(
                "EXISTS ({link} IN ({}))",
                sql_list(std::slice::from_ref(value), binds)
            ));
        }
        if list.empty {
            clauses.push(empty);
        }
    }
    if !list.excluded.is_empty() {
        clauses.push(format!(
            "NOT EXISTS ({link} IN ({}))",
            sql_list(&list.excluded, binds)
        ));
    }
    if list.not_empty {
        clauses.push(format!("EXISTS ({})", list.any_value));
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
        BookSortOrder::PublishedDesc => "books.pubdate DESC, books.id DESC".to_string(),
        BookSortOrder::PublishedAsc => "books.pubdate ASC, books.id ASC".to_string(),
        BookSortOrder::UpdatedDesc => "books.last_modified DESC, books.id DESC".to_string(),
        BookSortOrder::SeriesIndexAsc => format!(
            "books.series_index IS NULL ASC, books.series_index ASC, {TITLE_SORT} ASC, books.id ASC"
        ),
    }
}

/// The expressions a keyset cursor compares for one sort order.
struct CursorSort {
    /// The bare column or subquery holding the sort value.
    base: &'static str,
    /// The comparison expression over `base`.
    key: String,
    /// The expression producing the raw sort key stored in the cursor.
    raw: &'static str,
    /// Whether the comparison uses `collation_key` (text sorts) or plain
    /// text (timestamp sorts).
    collation: bool,
    ascending: bool,
}

impl CursorSort {
    fn for_order(sort: BookSortOrder) -> Result<Self, CalibreError> {
        const AUTHOR_BASE: &str = "(SELECT a.sort FROM books_authors_link bal \
             JOIN authors a ON a.id = bal.author \
             WHERE bal.book = books.id ORDER BY bal.id LIMIT 1)";
        let collation = |base: &'static str, ascending: bool| CursorSort {
            base,
            key: format!("collation_key({base})"),
            raw: base,
            collation: true,
            ascending,
        };
        let text = |base: &'static str, ascending: bool| CursorSort {
            base,
            key: format!("CAST({base} AS TEXT)"),
            raw: "",
            collation: false,
            ascending,
        };
        Ok(match sort {
            BookSortOrder::TitleAsc => collation("books.sort", true),
            BookSortOrder::TitleDesc => collation("books.sort", false),
            BookSortOrder::AuthorAsc => collation(AUTHOR_BASE, true),
            BookSortOrder::AuthorDesc => collation(AUTHOR_BASE, false),
            BookSortOrder::AddedDesc => CursorSort {
                raw: "CAST(books.timestamp AS TEXT)",
                ..text("books.timestamp", false)
            },
            BookSortOrder::AddedAsc => CursorSort {
                raw: "CAST(books.timestamp AS TEXT)",
                ..text("books.timestamp", true)
            },
            BookSortOrder::PublishedDesc => CursorSort {
                raw: "CAST(books.pubdate AS TEXT)",
                ..text("books.pubdate", false)
            },
            BookSortOrder::PublishedAsc => CursorSort {
                raw: "CAST(books.pubdate AS TEXT)",
                ..text("books.pubdate", true)
            },
            BookSortOrder::UpdatedDesc => CursorSort {
                raw: "CAST(books.last_modified AS TEXT)",
                ..text("books.last_modified", false)
            },
            BookSortOrder::SeriesIndexAsc => {
                return Err(CalibreError::InvalidCursor(
                    "series order does not support cursors".into(),
                ))
            }
        })
    }
}

fn encode_cursor_key(key: Option<&str>) -> String {
    match key {
        None => "null".to_string(),
        Some(key) => format!("s:{key}"),
    }
}

fn decode_cursor_key(key: &str) -> Result<Option<&str>, CalibreError> {
    if key == "null" {
        Ok(None)
    } else if let Some(key) = key.strip_prefix("s:") {
        Ok(Some(key))
    } else {
        Err(CalibreError::InvalidCursor("malformed sort key".into()))
    }
}

fn cursor_condition(
    spec: &CursorSort,
    cursor: &BookCursor,
) -> Result<(String, Vec<String>), CalibreError> {
    let key = decode_cursor_key(&cursor.sort_key)?;
    let id = cursor.last_book_id.as_i32();
    let base = spec.base;
    let key_expr = &spec.key;
    let mut binds = Vec::new();
    let clause = match (key, spec.ascending) {
        (Some(value), true) => {
            binds.extend([value.to_string(), value.to_string()]);
            if spec.collation {
                format!(
                    "({base} IS NOT NULL AND ({key_expr} > collation_key(?) \
                     OR ({key_expr} = collation_key(?) AND books.id > {id})))"
                )
            } else {
                format!(
                    "({base} IS NOT NULL AND ({key_expr} > ? \
                     OR ({key_expr} = ? AND books.id > {id})))"
                )
            }
        }
        (Some(value), false) => {
            binds.extend([value.to_string(), value.to_string()]);
            if spec.collation {
                format!(
                    "({base} IS NULL OR {key_expr} < collation_key(?) \
                     OR ({key_expr} = collation_key(?) AND books.id < {id}))"
                )
            } else {
                format!(
                    "({base} IS NULL OR {key_expr} < ? \
                     OR ({key_expr} = ? AND books.id < {id}))"
                )
            }
        }
        (None, true) => {
            format!("({base} IS NOT NULL OR ({base} IS NULL AND books.id > {id}))")
        }
        (None, false) => format!("({base} IS NULL AND books.id < {id})"),
    };
    Ok((clause, binds))
}

#[derive(QueryableByName)]
struct CursorKeyRow {
    #[diesel(sql_type = Nullable<Text>)]
    key: Option<String>,
}

/// The opaque sort key of one book under `sort`, for a next-page cursor.
pub(crate) fn cursor_for_book(
    conn: &mut SqliteConnection,
    sort: BookSortOrder,
    book_id: BookId,
) -> Result<String, CalibreError> {
    let spec = CursorSort::for_order(sort)?;
    let sql = format!(
        "SELECT {} AS key FROM books WHERE books.id = {}",
        spec.raw,
        book_id.as_i32()
    );
    let row: Option<CursorKeyRow> = sql_query(sql)
        .get_result(conn)
        .optional()
        .map_err(CalibreError::from)?;
    Ok(encode_cursor_key(row.and_then(|row| row.key).as_deref()))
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
    query_page_with_cursor(conn, filters, sort, limit, offset, None)
}

/// One page of matching book ids, in sorted order, optionally seeking after
/// `cursor` instead of paging by offset.
pub(crate) fn query_page_with_cursor(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    sort: BookSortOrder,
    limit: Option<i64>,
    offset: i64,
    cursor: Option<&BookCursor>,
) -> Result<Vec<BookId>, CalibreError> {
    let filter = FilterSql::new(filters);
    let order_sql = order_by_sql(sort);
    // SQLite treats a negative LIMIT as "no limit"; OFFSET still applies.
    let limit = limit.map(|l| l.max(0)).unwrap_or(-1);
    let offset = offset.max(0);
    let (cursor_sql, cursor_binds) = match cursor {
        Some(cursor) => {
            let spec = CursorSort::for_order(sort)?;
            let (clause, binds) = cursor_condition(&spec, cursor)?;
            (format!(" AND ({clause})"), binds)
        }
        None => (String::new(), Vec::new()),
    };

    let sql = format!(
        "SELECT books.id FROM books WHERE {}{cursor_sql} \
         ORDER BY {order_sql} LIMIT {limit} OFFSET {offset}",
        filter.sql
    );

    let rows: Vec<IdRow> = filter.load_with(conn, sql, &cursor_binds)?;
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

/// Facet counts over the books `filters` match. A language, format, tag or
/// author counts the books that would remain with it added, as filters
/// combine: one already on counts them all. Read state and place in a
/// series are each one choice, so they are counted with their own choice
/// left out.
pub(crate) fn query_facets(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
) -> Result<BookFacets, CalibreError> {
    let total = query_count(conn, filters)?;

    let unread_filters = filters.everywhere(&|filters| {
        filters.only_read = false;
        filters.only_unread = false;
    });
    let (unfiltered, read) = match filters.read_column {
        Some(n) => {
            let (all, read, _) = split_count(conn, &unread_filters, &is_read_sql(n), "1")?;
            (all, read)
        }
        None => (query_count(conn, &unread_filters)?, 0),
    };

    let (in_series_total, in_series, first_in_series) = split_count(
        conn,
        &filters.everywhere(&|filters| filters.sequence = None),
        IN_SERIES_SQL,
        FIRST_IN_SERIES_SQL,
    )?;

    let languages = value_counts(
        conn,
        filters,
        "fl.lang_code",
        "JOIN books_languages_link fll ON fll.book = books.id \
         JOIN languages fl ON fl.id = fll.lang_code",
    )?;

    let formats = value_counts(
        conn,
        filters,
        "upper(fd.format)",
        "JOIN data fd ON fd.book = books.id",
    )?;

    let tags = entity_counts(
        conn,
        filters,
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
        filters,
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

/// The values of `field` linked to the books `filters` match, at most
/// `limit` of them. With a `search`, only the values whose name contains it
/// (case-folded, as the book search folds), those starting with it first,
/// then those with a word starting with it, then the rest; each group in
/// the field's own order (see [`crate::FieldLinks::values`]).
pub(crate) fn field_values(
    conn: &mut SqliteConnection,
    filters: &BookPageFilters,
    field: BookListField,
    search: Option<&str>,
    limit: Option<i64>,
) -> Result<Vec<FieldValue>, CalibreError> {
    let filter = FilterSql::new(filters);
    let field_sql = crate::book_links::field_sql(field);
    let linked = match field {
        BookListField::Formats => "upper(v.format) IN (SELECT upper(d.format) FROM data d \
             JOIN scope ON scope.id = d.book)"
            .to_string(),
        _ => format!(
            "v.id IN (SELECT l.value FROM ({}) l JOIN scope ON scope.id = l.book)",
            field_sql.links
        ),
    };
    let name = field_sql.name;
    let mut after = Vec::new();
    let (matches, rank) = match search {
        Some(search) => {
            let escaped = escape_like(&crate::casefold::fold(search));
            after.push(format!("%{escaped}%"));
            after.push(format!("{escaped}%"));
            after.push(format!("% {escaped}%"));
            (
                format!(" AND casefold({name}) LIKE ? ESCAPE '\\'"),
                format!(
                    "CASE WHEN casefold({name}) LIKE ? ESCAPE '\\' THEN 0 \
                     WHEN casefold({name}) LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, "
                ),
            )
        }
        None => (String::new(), String::new()),
    };
    let limit = limit.map(|l| l.max(0)).unwrap_or(-1);
    let sql = format!(
        "WITH scope(id) AS (SELECT books.id FROM books WHERE {}) \
         {} WHERE {linked}{matches} ORDER BY {rank}{} LIMIT {limit}",
        filter.sql, field_sql.values, field_sql.order
    );
    let rows: Vec<crate::book_links::ValueRow> = filter.load_with(conn, sql, &after)?;
    Ok(rows.into_iter().map(|row| row.into_value()).collect())
}

/// `text` with its LIKE wildcards escaped.
fn escape_like(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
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
