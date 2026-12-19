//! Source contract types: what a source offers and what a feed entry carries.
//! Sources extract raw data and turn it into these types; Citadel owns
//! matching and stores. See ADR 0023.
use std::fmt;

use serde::{Deserialize, Serialize};

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq, Hash)]
#[serde(transparent)]
pub struct SourceId(pub String);

impl SourceId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<&str> for SourceId {
    fn from(value: &str) -> Self {
        Self(value.to_string())
    }
}

impl From<String> for SourceId {
    fn from(value: String) -> Self {
        Self(value)
    }
}

impl fmt::Display for SourceId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Capability {
    MetadataLookup,
    Covers,
    ShelfFeeds,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(
    Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord,
)]
#[serde(rename_all = "camelCase")]
pub enum ReadingStatus {
    WantToRead,
    CurrentlyReading,
    Read,
    Paused,
    DidNotFinish,
    Ignored,
}

impl ReadingStatus {
    pub fn slug(self) -> &'static str {
        match self {
            Self::WantToRead => "want-to-read",
            Self::CurrentlyReading => "currently-reading",
            Self::Read => "read",
            Self::Paused => "paused",
            Self::DidNotFinish => "did-not-finish",
            Self::Ignored => "ignored",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::WantToRead => "Want to read",
            Self::CurrentlyReading => "Currently reading",
            Self::Read => "Read",
            Self::Paused => "Paused",
            Self::DidNotFinish => "Did not finish",
            Self::Ignored => "Ignored",
        }
    }

    pub fn status_id(self) -> i32 {
        match self {
            Self::WantToRead => 1,
            Self::CurrentlyReading => 2,
            Self::Read => 3,
            Self::Paused => 4,
            Self::DidNotFinish => 5,
            Self::Ignored => 6,
        }
    }

    pub fn from_slug(slug: &str) -> Option<Self> {
        match slug.trim().to_ascii_lowercase().as_str() {
            "want-to-read" => Some(Self::WantToRead),
            "currently-reading" => Some(Self::CurrentlyReading),
            "read" => Some(Self::Read),
            "paused" => Some(Self::Paused),
            "did-not-finish" => Some(Self::DidNotFinish),
            "ignored" => Some(Self::Ignored),
            _ => None,
        }
    }

    pub fn from_id(id: i32) -> Option<Self> {
        match id {
            1 => Some(Self::WantToRead),
            2 => Some(Self::CurrentlyReading),
            3 => Some(Self::Read),
            4 => Some(Self::Paused),
            5 => Some(Self::DidNotFinish),
            6 => Some(Self::Ignored),
            _ => None,
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum FeedKind {
    ReadingStatus(ReadingStatus),
    List,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FeedRef {
    pub id: String,
    pub kind: FeedKind,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Feed {
    pub id: String,
    pub name: String,
    pub kind: FeedKind,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub entry_count: Option<u32>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub updated_at: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub web_url: Option<String>,
}

impl Feed {
    pub fn as_ref(&self) -> FeedRef {
        FeedRef {
            id: self.id.clone(),
            kind: self.kind,
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(
    Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord,
)]
#[serde(rename_all = "camelCase")]
pub enum IdentifierKind {
    HardcoverId,
    HardcoverSlug,
    HardcoverEditionId,
    Isbn,
    Asin,
    Goodreads,
    OpenLibrary,
}

impl IdentifierKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::HardcoverId => "hardcoverId",
            Self::HardcoverSlug => "hardcoverSlug",
            Self::HardcoverEditionId => "hardcoverEditionId",
            Self::Isbn => "isbn",
            Self::Asin => "asin",
            Self::Goodreads => "goodreads",
            Self::OpenLibrary => "openLibrary",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "hardcoverId" => Some(Self::HardcoverId),
            "hardcoverSlug" => Some(Self::HardcoverSlug),
            "hardcoverEditionId" => Some(Self::HardcoverEditionId),
            "isbn" => Some(Self::Isbn),
            "asin" => Some(Self::Asin),
            "goodreads" => Some(Self::Goodreads),
            "openLibrary" => Some(Self::OpenLibrary),
            _ => None,
        }
    }
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct Identifier {
    pub kind: IdentifierKind,
    pub value: String,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FeedEntry {
    pub id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub identifiers: Vec<Identifier>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub added_at: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub position: Option<i64>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub web_url: Option<String>,
}

#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SnapshotStatus {
    Ok,
    Stale,
    Failed,
}

impl SnapshotStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Stale => "stale",
            Self::Failed => "failed",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "ok" => Some(Self::Ok),
            "stale" => Some(Self::Stale),
            "failed" => Some(Self::Failed),
            _ => None,
        }
    }
}

/// One reader's connected account at a source that can feed shelves.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceConnection {
    pub source: SourceId,
    pub display_name: String,
    /// The provider account's name, when it reported one.
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub account_name: Option<String>,
    pub capabilities: Vec<Capability>,
    pub created_at: i64,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub verified_at: Option<i64>,
    pub needs_reentry: bool,
}

/// A source attached to a shelf.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShelfSource {
    pub id: String,
    pub shelf_id: String,
    pub source: SourceId,
    pub feed_id: String,
    pub feed_name: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub feed_web_url: Option<String>,
    pub position: i32,
    pub created_at: i64,
}

/// A feed entry that matched no book in the shelf's library.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnmatchedSourceEntry {
    pub entry_id: String,
    pub title: String,
    pub authors: Vec<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub added_at: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub position: Option<i64>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub web_url: Option<String>,
}

/// A feed the reader has chosen in Edit Shelf but not yet saved.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceFeedRef {
    pub source: SourceId,
    pub feed_id: String,
}

/// A feed prepared for Edit Shelf: its snapshot state and matches against
/// one library.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PreparedSourceFeed {
    pub source: SourceId,
    pub feed_id: String,
    pub feed_name: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub feed_web_url: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub fetched_at: Option<i64>,
    pub last_attempt_at: i64,
    pub status: SnapshotStatus,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_code: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_message: Option<String>,
    pub matched_book_ids: Vec<String>,
    pub unmatched_count: u32,
    pub unmatched_entries: Vec<UnmatchedSourceEntry>,
}

/// A shelf's source with its snapshot state and unmatched entries.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShelfSourceStatus {
    pub id: String,
    pub shelf_id: String,
    pub source: SourceId,
    pub feed_id: String,
    pub feed_name: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub feed_web_url: Option<String>,
    pub position: i32,
    pub created_at: i64,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub fetched_at: Option<i64>,
    pub last_attempt_at: i64,
    pub status: SnapshotStatus,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_code: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_message: Option<String>,
    /// The library's books this feed matched, which the shelf shows unless
    /// left out by hand.
    pub matched_book_ids: Vec<String>,
    pub unmatched_entries: Vec<UnmatchedSourceEntry>,
}

/// The request to attach a feed to a shelf.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewShelfSource {
    pub source: SourceId,
    pub feed_id: String,
}

/// The request to link a shelf to every feed another of the reader's shelves
/// uses, as a shelf saved or duplicated from it does.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShelfSourcesCopy {
    pub from_shelf_id: String,
}

/// A snapshot's refresh state, as returned by a manual refresh.
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
#[derive(Serialize, Deserialize, specta::Type, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceSnapshot {
    pub source: SourceId,
    pub feed_id: String,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub fetched_at: Option<i64>,
    pub last_attempt_at: i64,
    pub status: SnapshotStatus,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_code: Option<String>,
    #[cfg_attr(feature = "openapi", schema(required = true))]
    pub error_message: Option<String>,
}
