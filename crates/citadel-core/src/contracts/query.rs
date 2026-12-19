use crate::{LibraryAuthor, LibraryBook};
use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, Default)]
pub enum BookSortOrder {
    #[default]
    TitleAsc,
    TitleDesc,
    AuthorAsc,
    AuthorDesc,
    AddedDesc,
    AddedAsc,
    PublishedDesc,
    PublishedAsc,
}

impl From<BookSortOrder> for libcalibre::BookSortOrder {
    fn from(sort: BookSortOrder) -> Self {
        match sort {
            BookSortOrder::TitleAsc => libcalibre::BookSortOrder::TitleAsc,
            BookSortOrder::TitleDesc => libcalibre::BookSortOrder::TitleDesc,
            BookSortOrder::AuthorAsc => libcalibre::BookSortOrder::AuthorAsc,
            BookSortOrder::AuthorDesc => libcalibre::BookSortOrder::AuthorDesc,
            BookSortOrder::AddedDesc => libcalibre::BookSortOrder::AddedDesc,
            BookSortOrder::AddedAsc => libcalibre::BookSortOrder::AddedAsc,
            BookSortOrder::PublishedDesc => libcalibre::BookSortOrder::PublishedDesc,
            BookSortOrder::PublishedAsc => libcalibre::BookSortOrder::PublishedAsc,
        }
    }
}

/// Where a book stands in a series. `FirstInSeries` is book one: a series
/// index of 1, so a prequel numbered 0 or 0.5 is not the start.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum BookSequence {
    FirstInSeries,
    InSeries,
    Standalone,
}

impl From<BookSequence> for libcalibre::BookSequence {
    fn from(sequence: BookSequence) -> Self {
        match sequence {
            BookSequence::FirstInSeries => libcalibre::BookSequence::FirstInSeries,
            BookSequence::InSeries => libcalibre::BookSequence::InSeries,
            BookSequence::Standalone => libcalibre::BookSequence::Standalone,
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReadState {
    Read,
    Unread,
}

impl From<ReadState> for libcalibre::ReadState {
    fn from(state: ReadState) -> Self {
        match state {
            ReadState::Read => libcalibre::ReadState::Read,
            ReadState::Unread => libcalibre::ReadState::Unread,
        }
    }
}

/// A value list of `LibraryBookQuery`, named in its `match_any`.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum BookListField {
    Authors,
    Series,
    Tags,
    Publishers,
    Languages,
    Formats,
}

impl From<BookListField> for libcalibre::BookListField {
    fn from(field: BookListField) -> Self {
        match field {
            BookListField::Authors => libcalibre::BookListField::Authors,
            BookListField::Series => libcalibre::BookListField::Series,
            BookListField::Tags => libcalibre::BookListField::Tags,
            BookListField::Publishers => libcalibre::BookListField::Publishers,
            BookListField::Languages => libcalibre::BookListField::Languages,
            BookListField::Formats => libcalibre::BookListField::Formats,
        }
    }
}

impl From<libcalibre::BookListField> for BookListField {
    fn from(field: libcalibre::BookListField) -> Self {
        match field {
            libcalibre::BookListField::Authors => BookListField::Authors,
            libcalibre::BookListField::Series => BookListField::Series,
            libcalibre::BookListField::Tags => BookListField::Tags,
            libcalibre::BookListField::Publishers => BookListField::Publishers,
            libcalibre::BookListField::Languages => BookListField::Languages,
            libcalibre::BookListField::Formats => BookListField::Formats,
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default)]
pub struct LibraryBookQuery {
    /// Substring match across title, author names, and series names.
    /// `None` or empty text matches all books.
    pub text: Option<String>,
    /// Every filter combines with every other, and each list keeps only the
    /// books that have all of its values: two tags means books with both.
    /// A list named in `match_any` keeps the books that have any of them.
    #[serde(default)]
    pub author_ids: Vec<String>,
    #[serde(default)]
    pub series_ids: Vec<i32>,
    #[serde(default)]
    pub tag_ids: Vec<i32>,
    #[serde(default)]
    pub publisher_ids: Vec<i32>,
    /// Calibre language codes, e.g. `fra`.
    #[serde(default)]
    pub languages: Vec<String>,
    /// File formats, e.g. `EPUB`, compared case-insensitively.
    #[serde(default)]
    pub formats: Vec<String>,
    /// Each excluded list keeps only the books that have none of its values.
    #[serde(default)]
    pub excluded_author_ids: Vec<String>,
    #[serde(default)]
    pub excluded_series_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_tag_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_publisher_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_languages: Vec<String>,
    #[serde(default)]
    pub excluded_formats: Vec<String>,
    /// Books matched whatever the filters say, unless excluded.
    #[serde(default)]
    pub include_book_ids: Vec<String>,
    /// Books never matched, whatever the filters say.
    #[serde(default)]
    pub exclude_book_ids: Vec<String>,
    /// Book ids matched from the shelf's linked sources, unioned into the
    /// shelf like `include_book_ids` (ADR 0024 step 4).
    #[serde(default)]
    pub source_book_ids: Vec<String>,
    /// Hosts resolve this shelf's source matches into `source_book_ids`
    /// before querying; `LibraryService` never reads it.
    #[serde(default)]
    pub source_shelf_id: Option<String>,
    /// Draft source feeds chosen in Edit Shelf; hosts resolve each feed's
    /// matches into `source_book_ids` before querying.
    #[serde(default)]
    pub draft_source_feeds: Vec<crate::contracts::SourceFeedRef>,
    /// Only the included books (none when empty), still narrowed by the rest.
    #[serde(default)]
    pub only_included: bool,
    /// A grouped filter expression, alongside the flat filters above.
    #[serde(default)]
    pub rules: Option<FilterExpression>,
    /// Narrows what the rest of the query keeps (the books its filters
    /// match, with those included and less those excluded) to the books
    /// these filters also match. A shelf's rules and hand-picked books,
    /// say, with filters laid over it for a while: a book picked by hand
    /// stays only if it matches them. The Filter menu's values are chosen
    /// here; see `FilterValuesQuery`.
    #[serde(default)]
    pub narrow: Option<LibraryBookFilter>,
    /// The lists whose values combine by any rather than all.
    #[serde(default)]
    pub match_any: Vec<BookListField>,
    /// Fields in which a book has no value ("Series: none"): no series, no
    /// tags, no publisher, no language, no file. No value counts as one
    /// more value of the field's list, so with the field in `match_any` a
    /// book with no value or any listed value matches, and otherwise a book
    /// needs no value and every listed value (none, once values are listed).
    #[serde(default)]
    pub empty_fields: Vec<BookListField>,
    /// Fields in which a book has at least one value: books with none are
    /// left out.
    #[serde(default)]
    pub excluded_empty_fields: Vec<BookListField>,
    #[serde(default)]
    pub sequence: Option<BookSequence>,
    /// Without a read column, `Unread` matches every book and `Read` none.
    #[serde(default)]
    pub read_state: Option<ReadState>,
    /// The same as `read_state: Unread`.
    pub hide_read: bool,
    pub sort: BookSortOrder,
    /// Page size. `None` returns all matches.
    pub limit: Option<u32>,
    pub offset: u32,
}

/// The filters of a [`LibraryBookQuery`], as its `narrow` takes them: each
/// means what the query's field of the same name means.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default)]
pub struct LibraryBookFilter {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub author_ids: Vec<String>,
    #[serde(default)]
    pub series_ids: Vec<i32>,
    #[serde(default)]
    pub tag_ids: Vec<i32>,
    #[serde(default)]
    pub publisher_ids: Vec<i32>,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub formats: Vec<String>,
    #[serde(default)]
    pub excluded_author_ids: Vec<String>,
    #[serde(default)]
    pub excluded_series_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_tag_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_publisher_ids: Vec<i32>,
    #[serde(default)]
    pub excluded_languages: Vec<String>,
    #[serde(default)]
    pub excluded_formats: Vec<String>,
    #[serde(default)]
    pub only_included: bool,
    #[serde(default)]
    pub match_any: Vec<BookListField>,
    #[serde(default)]
    pub empty_fields: Vec<BookListField>,
    #[serde(default)]
    pub excluded_empty_fields: Vec<BookListField>,
    #[serde(default)]
    pub sequence: Option<BookSequence>,
    #[serde(default)]
    pub read_state: Option<ReadState>,
    #[serde(default)]
    pub hide_read: bool,
    /// A grouped filter expression, alongside the flat filters above.
    #[serde(default)]
    pub rules: Option<FilterExpression>,
}

impl From<LibraryBookFilter> for LibraryBookQuery {
    fn from(filter: LibraryBookFilter) -> Self {
        Self {
            text: filter.text,
            author_ids: filter.author_ids,
            series_ids: filter.series_ids,
            tag_ids: filter.tag_ids,
            publisher_ids: filter.publisher_ids,
            languages: filter.languages,
            formats: filter.formats,
            excluded_author_ids: filter.excluded_author_ids,
            excluded_series_ids: filter.excluded_series_ids,
            excluded_tag_ids: filter.excluded_tag_ids,
            excluded_publisher_ids: filter.excluded_publisher_ids,
            excluded_languages: filter.excluded_languages,
            excluded_formats: filter.excluded_formats,
            only_included: filter.only_included,
            match_any: filter.match_any,
            empty_fields: filter.empty_fields,
            excluded_empty_fields: filter.excluded_empty_fields,
            sequence: filter.sequence,
            read_state: filter.read_state,
            hide_read: filter.hide_read,
            rules: filter.rules,
            ..Self::default()
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct LibraryBookPage {
    pub items: Vec<LibraryBook>,
    /// Total number of books matching the filters, ignoring limit/offset.
    pub total: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct LibrarySeries {
    pub id: i32,
    pub name: String,
    pub book_count: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct LibraryTag {
    pub id: i32,
    pub name: String,
    pub book_count: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct LibraryPublisher {
    pub id: i32,
    pub name: String,
    pub book_count: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FacetValue {
    pub value: String,
    pub count: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FacetEntity {
    pub id: i32,
    pub name: String,
    pub count: u32,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FacetAuthor {
    /// The same form as `LibraryBookQuery.author_ids`.
    pub id: String,
    pub name: String,
    pub count: u32,
}

/// Book counts for a `LibraryBookQuery`, by dimension. A language, format,
/// tag or author counts the books that would remain with it added to the
/// query; read state and place in a series are each one choice, counted
/// with the query's own choice left out.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct LibraryBookFacets {
    /// Books matching the whole query, ignoring limit, offset and sort.
    pub total: u32,
    pub has_read_column: bool,
    pub read: u32,
    pub unread: u32,
    pub first_in_series: u32,
    pub in_series: u32,
    pub standalone: u32,
    /// Every language code, most books first, then by code.
    pub languages: Vec<FacetValue>,
    /// Every format, upper-case, most books first, then by format.
    pub formats: Vec<FacetValue>,
    /// The top eight tags, most books first, then by name.
    pub tags: Vec<FacetEntity>,
    /// The top eight authors, most books first, then by name.
    pub authors: Vec<FacetAuthor>,
}

/// A value of a filter field, as `LibraryBookQuery`'s lists take it: an
/// author's id as text, a series', tag's or publisher's id as a number, a
/// language code or an upper-case format as text.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(untagged)]
pub enum FilterValueId {
    Number(i32),
    Text(String),
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FilterValue {
    pub value: FilterValueId,
    /// The author's, series', tag's or publisher's name; the language's
    /// English name (its code in upper case when the app doesn't know it);
    /// the format.
    pub name: String,
}

/// How a filter expression's items combine: all of them, or any one.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum FilterMatch {
    #[default]
    All,
    Any,
}

/// A filter expression: a top-level match and its conditions and groups.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default, PartialEq, Eq)]
pub struct FilterExpression {
    #[serde(rename = "match")]
    pub match_: FilterMatch,
    #[serde(default)]
    pub items: Vec<FilterItem>,
}

/// One item of a filter expression: a condition or a group of conditions.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind")]
pub enum FilterItem {
    Condition(FilterCondition),
    Group(FilterGroup),
}

/// A group of conditions combining by its own match. One level today:
/// Citadel rejects a group inside a group.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FilterGroup {
    #[serde(rename = "match")]
    pub match_: FilterMatch,
    #[cfg_attr(feature = "openapi", schema(no_recursion))]
    pub items: Vec<FilterItem>,
}

/// How a list condition combines its values.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum ListOperator {
    AllOf,
    AnyOf,
    NoneOf,
}

/// One condition of a filter expression.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "field")]
pub enum FilterCondition {
    List {
        list: BookListField,
        operator: ListOperator,
        #[serde(default)]
        values: Vec<FilterValueId>,
        /// The "None" value is one of them.
        #[serde(default)]
        none: bool,
    },
    ReadState {
        state: ReadState,
    },
    Sequence {
        sequence: BookSequence,
    },
}

/// Where the condition a value list is for sits in `query.rules`: the
/// top-level item index, then, when that item is a group, the condition
/// index inside it.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FilterPath {
    pub item: usize,
    #[serde(default)]
    pub condition: Option<usize>,
}

/// Which values of `field` the books `query` keeps have.
///
/// A field whose values combine by any of (named in `query.match_any`)
/// leaves its own included values out of the scope, so its other values
/// can widen the choice; one combining by all of keeps them, so only values
/// that occur with them are listed. Left-out values always stay left out.
/// With `query.narrow`, that rule applies to the narrowing filters, where
/// values are chosen; the rest of the query stays whole.
/// Sort, limit and offset of `query` are ignored.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug)]
pub struct FilterValuesQuery {
    pub query: LibraryBookQuery,
    pub field: BookListField,
    /// Keeps the values whose name contains it, ignoring case: those
    /// starting with it first, then those with a word starting with it. A
    /// language matches by its name or its code.
    #[serde(default)]
    pub search: Option<String>,
    /// At most this many values. `None` lists them all.
    #[serde(default)]
    pub limit: Option<u32>,
    /// The condition in `query.rules` the values are for; without it,
    /// today's flat scope rule applies.
    #[serde(default)]
    pub at: Option<FilterPath>,
}

/// Values in the field's order: authors, series and publishers by sort
/// name, tags by name, languages by name, formats by format.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
pub struct FilterValuePage {
    pub values: Vec<FilterValue>,
    /// More values match than the limit let through.
    pub more: bool,
    /// A book in the field's scope has no value in it, so "none" (the
    /// field in `empty_fields`) would keep books. The scope is the values'
    /// scope, whatever the search; for authors, normally false.
    #[serde(default)]
    pub has_empty: bool,
}

/// Opt-in sidecar sections of a [`BookViewQuery`]. Empty means books, total
/// and next_cursor only.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum BookViewInclude {
    /// Counts of the narrowed query by dimension, from the filter index.
    Facets,
    /// Total count of the shelf or place baseline (`base_query`), ignoring
    /// its own limit and offset and the narrowing query's filters.
    BaseTotal,
    /// Facet counts for the shelf or place baseline (`base_query`).
    BaseFacets,
    /// The filter fields with at least one value in the narrowed query.
    FilterFields,
    /// Requested thumbnails for the returned books. Hosts may answer this
    /// from their thumbnail cache; the core response leaves thumbnails to
    /// the existing thumbnail endpoint.
    Thumbnails,
}

/// The request of `POST /api/v0/views/books` and `clb_query_book_view`:
/// one filtered, sorted page of books plus opt-in sidecars.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug)]
pub struct BookViewQuery {
    /// The effective filter, sort, limit and offset of the view. A shelf or
    /// place baseline is represented the same way as everywhere else in the
    /// query model: its filters are in the query (or its `narrow`) while
    /// temporary filters narrow it.
    pub query: LibraryBookQuery,
    /// The shelf or place baseline whose total (`base_total`) and facets
    /// (`base_facets`) can be requested alongside the narrowed result.
    #[serde(default)]
    pub base_query: Option<LibraryBookQuery>,
    /// A stateless base64url keyset cursor from a previous response's
    /// `next_cursor`. When present it takes precedence over `query.offset`.
    #[serde(default)]
    pub cursor: Option<String>,
    /// Sidecar sections to compute; empty returns books, total and
    /// `next_cursor` only.
    #[serde(default)]
    pub include: Vec<BookViewInclude>,
}

/// One batched book view response, shared by HTTP and desktop IPC.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct BookViewResponse {
    pub items: Vec<LibraryBook>,
    /// Books matching the effective query, ignoring limit, offset and cursor.
    pub total: usize,
    /// Opaque cursor for the next sorted page, when another page exists.
    pub next_cursor: Option<String>,
    /// The baseline's total, when `BaseTotal` was requested with `base_query`.
    pub base_total: Option<usize>,
    /// Counts of the effective query, when `Facets` was requested.
    pub facets: Option<LibraryBookFacets>,
    /// Counts of `base_query`, when `BaseFacets` was requested with a baseline.
    pub base_facets: Option<LibraryBookFacets>,
    /// Filter fields with values in the effective query, when `FilterFields`
    /// was requested.
    pub filter_fields: Option<Vec<BookListField>>,
}

/// The subject lists a [`SubjectViewQuery`] can return.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
pub enum SubjectViewKind {
    Authors,
    Series,
    Tags,
    Publishers,
}

/// The request of `POST /api/v0/views/subjects` and
/// `clb_query_subject_view`: a clean batched listing of subject values with
/// their book counts.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default)]
pub struct SubjectViewQuery {
    /// Which subject list to return. `None` returns all four lists in one
    /// batched response.
    #[serde(default)]
    pub kind: Option<SubjectViewKind>,
    /// Only subjects whose name contains this text, ignoring case.
    #[serde(default)]
    pub search: Option<String>,
    /// At most this many subjects per returned list. `None` returns all.
    #[serde(default)]
    pub limit: Option<u32>,
    /// Subjects to skip in each returned list.
    #[serde(default)]
    pub offset: u32,
}

/// The subject lists a [`SubjectViewQuery`] selected, each with its counts.
/// Lists that were not requested are empty.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone)]
pub struct SubjectViewResponse {
    pub authors: Vec<LibraryAuthor>,
    pub series: Vec<LibrarySeries>,
    pub tags: Vec<LibraryTag>,
    pub publishers: Vec<LibraryPublisher>,
}
