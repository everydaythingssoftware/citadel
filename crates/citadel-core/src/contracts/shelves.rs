use serde::{Deserialize, Serialize};

use super::{FilterExpression, SourceId};

/// How a shelf sorts its books. Mirrors the frontend's `LibraryBookSortOrderKey`.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ShelfSortOrder {
    NameAz,
    NameZa,
    #[default]
    AuthorAz,
    AuthorZa,
    AddedNewest,
    AddedOldest,
}

impl ShelfSortOrder {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NameAz => "nameAz",
            Self::NameZa => "nameZa",
            Self::AuthorAz => "authorAz",
            Self::AuthorZa => "authorZa",
            Self::AddedNewest => "addedNewest",
            Self::AddedOldest => "addedOldest",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "nameAz" => Some(Self::NameAz),
            "nameZa" => Some(Self::NameZa),
            "authorAz" => Some(Self::AuthorAz),
            "authorZa" => Some(Self::AuthorZa),
            "addedNewest" => Some(Self::AddedNewest),
            "addedOldest" => Some(Self::AddedOldest),
            _ => None,
        }
    }
}

/// One shelf, with its rules, scalars and hand-picked members.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Shelf {
    pub id: String,
    pub library_id: String,
    pub name: String,
    pub position: i32,
    pub rules: FilterExpression,
    pub query: String,
    pub sort_order: ShelfSortOrder,
    pub hide_read: bool,
    pub include_book_ids: Vec<String>,
    pub exclude_book_ids: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

/// A source feed that matched a book on a shelf, for the book drawer's line.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookShelfSource {
    pub source: SourceId,
    pub feed_id: String,
    pub feed_name: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub feed_web_url: Option<String>,
    pub entry_title: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub entry_web_url: Option<String>,
}

/// A shelf holding a book, and the source feed that put it there if any.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookShelfPlacement {
    pub shelf_id: String,
    pub shelf_name: String,
    pub position: i32,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub source: Option<BookShelfSource>,
}

/// A new shelf. `id` is only supplied by legacy imports, to keep old shelf links.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewShelf {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub rules: FilterExpression,
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub sort_order: ShelfSortOrder,
    #[serde(default)]
    pub hide_read: bool,
    #[serde(default)]
    pub include_book_ids: Vec<String>,
    #[serde(default)]
    pub exclude_book_ids: Vec<String>,
}

/// A full replacement of a shelf's name, rules, scalars and members.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShelfUpdate {
    pub name: String,
    #[serde(default)]
    pub rules: FilterExpression,
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub sort_order: ShelfSortOrder,
    #[serde(default)]
    pub hide_read: bool,
    #[serde(default)]
    pub include_book_ids: Vec<String>,
    #[serde(default)]
    pub exclude_book_ids: Vec<String>,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShelfRename {
    pub name: String,
}

/// The shelf ids of one library in their new sidebar order.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShelfOrder {
    pub ordered_ids: Vec<String>,
}

/// A shelf from the desktop's old `settings.json`, ready to import.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LegacyShelf {
    pub id: String,
    pub name: String,
    /// The registered Calibre UUID the shelf belonged to; none means every library.
    #[serde(default)]
    pub library_id: Option<String>,
    #[serde(default)]
    pub rules: FilterExpression,
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub sort_order: ShelfSortOrder,
    #[serde(default)]
    pub hide_read: bool,
    #[serde(default)]
    pub include_book_ids: Vec<String>,
    #[serde(default)]
    pub exclude_book_ids: Vec<String>,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SkippedLegacyShelf {
    pub id: String,
    pub name: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub library_id: Option<String>,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LegacyShelfImportReport {
    /// The imported shelves, including copies already present on a re-run.
    pub imported: Vec<Shelf>,
    /// Shelves skipped because their library isn't registered.
    pub skipped: Vec<SkippedLegacyShelf>,
}
