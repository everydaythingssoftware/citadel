use crate::LibraryBook;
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

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default)]
pub struct LibraryBookQuery {
    /// Substring match across title, author names, and series names.
    /// `None` or empty text matches all books.
    pub text: Option<String>,
    /// Every filter combines with every other, and each list keeps only the
    /// books that have all of its values: two tags means books with both.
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
