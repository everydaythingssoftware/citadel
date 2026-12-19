//! Shared source operations owned by Citadel: identifier matching, snapshots,
//! refresh and staleness (ADR 0023).
pub mod matcher;
mod service;

pub use service::{
    library_identifiers_hash, resolve_query_sources, RefreshSummary, SourceError, SourceFeedClient,
    SourceFetchError, SourceFetchErrorKind, SourceFuture, SourceService,
};

use std::time::{SystemTime, UNIX_EPOCH};

use crate::contracts::Capability;

/// Wall-clock seconds for hosts and the scheduler; tests pass explicit times.
pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or_default()
}

pub const HARDCOVER_SOURCE_ID: &str = "hardcover";
pub const HARDCOVER_CAPABILITIES: &[Capability] = &[
    Capability::MetadataLookup,
    Capability::Covers,
    Capability::ShelfFeeds,
];

/// Background refresh interval for every feed a reader uses (ADR 0023).
pub const BACKGROUND_REFRESH_INTERVAL_SECONDS: i64 = 15 * 60;
/// How often hosts run the background scheduler; the policy lives in core.
pub const SCHEDULER_TICK_SECONDS: u64 = 60;
/// Manual Refresh button cap, per user and source.
pub const MANUAL_REFRESH_LIMIT: usize = 3;
pub const MANUAL_REFRESH_WINDOW_SECONDS: i64 = 10 * 60;

pub struct SourceDefinition {
    pub id: &'static str,
    pub display_name: &'static str,
    pub capabilities: &'static [Capability],
}

pub const SOURCES: &[SourceDefinition] = &[SourceDefinition {
    id: HARDCOVER_SOURCE_ID,
    display_name: "Hardcover",
    capabilities: HARDCOVER_CAPABILITIES,
}];

pub fn source_definition(id: &str) -> Option<&'static SourceDefinition> {
    SOURCES.iter().find(|source| source.id == id)
}
