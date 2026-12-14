use crate::LibraryBook;
use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug)]
pub enum BookSortOrder {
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

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug)]
pub struct LibraryBookQuery {
    /// Substring match across title, author names, and series names.
    /// `None` or empty text matches all books.
    pub text: Option<String>,
    /// Only books by every one of these authors. As with the other id lists,
    /// an empty or omitted list doesn't filter.
    #[serde(default)]
    pub author_ids: Vec<String>,
    /// Only books in every one of these series.
    #[serde(default)]
    pub series_ids: Vec<i32>,
    /// Only books carrying every one of these tags: two tags means books
    /// with both.
    #[serde(default)]
    pub tag_ids: Vec<i32>,
    /// Only books from every one of these publishers.
    #[serde(default)]
    pub publisher_ids: Vec<i32>,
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
