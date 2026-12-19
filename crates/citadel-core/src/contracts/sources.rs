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
