//! Snapshot refresh, staleness, manual refresh caps and identifier matching
//! for shelf sources (ADR 0023, ADR 0024).
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt,
    future::Future,
    path::Path,
    pin::Pin,
};

use sha2::{Digest, Sha256};

use super::matcher::{load_library_identifiers, LibraryBookIdentifiers, LibraryIndex};
use super::{
    source_definition, BACKGROUND_REFRESH_INTERVAL_SECONDS, MANUAL_REFRESH_LIMIT,
    MANUAL_REFRESH_WINDOW_SECONDS,
};
use crate::{
    contracts::{
        Capability, Feed, FeedEntry, FeedKind, FeedRef, Identifier, IdentifierKind,
        PreparedSourceFeed, ShelfSourceStatus, SnapshotStatus, SourceConnection, SourceFeedRef,
        SourceId, SourceSnapshot, UnmatchedSourceEntry,
    },
    error::{LibraryError, LibraryErrorCode},
    store::{CitadelStore, NewShelfSourceRecord, SnapshotRecord, StoreError},
    vault::Vault,
};

pub type SourceFuture<'a, TValue> =
    Pin<Box<dyn Future<Output = Result<TValue, SourceFetchError>> + Send + 'a>>;

/// A source's extract layer: list feeds and fetch one feed's entries.
pub trait SourceFeedClient: Send + Sync {
    fn list_feeds<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
    ) -> SourceFuture<'a, Vec<Feed>>;

    /// Like `list_feeds`, but may answer from a recent listing, so naming a
    /// feed the person just picked costs no request.
    fn recent_feeds<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
    ) -> SourceFuture<'a, Vec<Feed>> {
        self.list_feeds(source, credential)
    }

    fn fetch_entries<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
        feed: &'a FeedRef,
    ) -> SourceFuture<'a, Vec<FeedEntry>>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SourceFetchErrorKind {
    Unauthorized,
    RateLimited { retry_after_secs: u64 },
    Unavailable,
    InvalidArgument,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SourceFetchError {
    pub kind: SourceFetchErrorKind,
    pub message: String,
}

impl SourceFetchError {
    pub fn new(kind: SourceFetchErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SourceError {
    pub code: LibraryErrorCode,
    pub message: String,
    pub retry_after_secs: Option<u64>,
}

impl SourceError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: LibraryErrorCode::InvalidArgument,
            message: message.into(),
            retry_after_secs: None,
        }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self {
            code: LibraryErrorCode::NotFound,
            message: message.into(),
            retry_after_secs: None,
        }
    }

    pub fn unavailable(message: impl Into<String>) -> Self {
        Self {
            code: LibraryErrorCode::Unavailable,
            message: message.into(),
            retry_after_secs: None,
        }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self {
            code: LibraryErrorCode::Internal,
            message: message.into(),
            retry_after_secs: None,
        }
    }

    pub fn rate_limited(message: impl Into<String>, retry_after_secs: u64) -> Self {
        Self {
            code: LibraryErrorCode::RateLimited,
            message: message.into(),
            retry_after_secs: Some(retry_after_secs.max(1)),
        }
    }
}

impl fmt::Display for SourceError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for SourceError {}

impl From<LibraryError> for SourceError {
    fn from(error: LibraryError) -> Self {
        Self {
            code: error.code,
            message: error.message,
            retry_after_secs: None,
        }
    }
}

impl From<StoreError> for SourceError {
    fn from(error: StoreError) -> Self {
        LibraryError::from(error).into()
    }
}

impl From<libcalibre::CalibreError> for SourceError {
    fn from(error: libcalibre::CalibreError) -> Self {
        LibraryError::from(error).into()
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RefreshSummary {
    pub attempted: usize,
    pub succeeded: usize,
    pub failed: usize,
}

pub struct SourceService<'a> {
    store: &'a CitadelStore,
    vault: &'a Vault,
    client: &'a dyn SourceFeedClient,
}

impl<'a> SourceService<'a> {
    pub fn new(
        store: &'a CitadelStore,
        vault: &'a Vault,
        client: &'a dyn SourceFeedClient,
    ) -> Self {
        Self {
            store,
            vault,
            client,
        }
    }

    pub fn list_connections(&self, user_id: &str) -> Result<Vec<SourceConnection>, SourceError> {
        let credentials = self.store.provider_credentials(self.vault, user_id)?;
        Ok(credentials
            .into_iter()
            .filter_map(|credential| {
                let definition = source_definition(&credential.provider)?;
                if !definition.capabilities.contains(&Capability::ShelfFeeds) {
                    return None;
                }
                Some(SourceConnection {
                    source: SourceId(definition.id.to_string()),
                    display_name: definition.display_name.to_string(),
                    account_name: credential.label,
                    capabilities: definition.capabilities.to_vec(),
                    created_at: credential.created_at,
                    verified_at: credential.verified_at,
                    needs_reentry: credential.needs_reentry,
                })
            })
            .collect())
    }

    pub async fn list_feeds(&self, user_id: &str, source: &str) -> Result<Vec<Feed>, SourceError> {
        let definition = shelf_feed_source(source)?;
        let credential = self.credential(user_id, source)?;
        self.client
            .list_feeds(source, &credential)
            .await
            .map_err(|error| list_fetch_error(definition.display_name, error))
    }

    pub async fn add_shelf_source(
        &self,
        user_id: &str,
        shelf_id: &str,
        source: &str,
        feed_id: &str,
        now: i64,
    ) -> Result<ShelfSourceStatus, SourceError> {
        let shelf = self.store.get_shelf(user_id, shelf_id)?;
        let definition = shelf_feed_source(source)?;
        let credential = self.credential(user_id, source)?;
        let feed = self
            .find_feed(source, definition.display_name, &credential, feed_id)
            .await?;
        let feed_kind = serde_json::to_string(&feed.kind)
            .map_err(|error| SourceError::internal(error.to_string()))?;

        let snapshot = match self.store.snapshot(user_id, source, feed_id)? {
            Some(snapshot) => snapshot,
            None => {
                let entries = self
                    .client
                    .fetch_entries(source, &credential, &feed.as_ref())
                    .await
                    .map_err(|error| list_fetch_error(definition.display_name, error))?;
                self.store
                    .save_snapshot_success(user_id, source, feed_id, now, &entries, None)?
            }
        };

        self.store.add_shelf_source(
            user_id,
            shelf_id,
            NewShelfSourceRecord {
                id: uuid::Uuid::new_v4().to_string(),
                source: source.to_string(),
                feed_id: feed_id.to_string(),
                feed_kind,
                feed_name: feed.name,
                feed_web_url: feed.web_url,
            },
        )?;
        self.rematch_snapshot_if_needed(snapshot.id, &shelf.library_id, now)?;
        self.shelf_source_status_for(user_id, shelf_id, source, feed_id)
    }

    /// Ensures a feed's snapshot is fresh enough, matches it against
    /// `library_id` and reports its state without linking it to a shelf.
    pub async fn prepare_feed(
        &self,
        user_id: &str,
        library_id: &str,
        source: &str,
        feed_id: &str,
        now: i64,
    ) -> Result<PreparedSourceFeed, SourceError> {
        let definition = shelf_feed_source(source)?;
        self.store.library(library_id)?;
        let credential = self.credential(user_id, source)?;
        let feed = self
            .find_feed(source, definition.display_name, &credential, feed_id)
            .await?;

        let existing = self.store.snapshot(user_id, source, feed_id)?;
        let needs_fetch = match &existing {
            None => true,
            Some(snapshot) => match snapshot.fetched_at {
                None => true,
                Some(fetched_at) => {
                    fetched_at <= now.saturating_sub(BACKGROUND_REFRESH_INTERVAL_SECONDS)
                }
            },
        };
        let snapshot = if needs_fetch {
            match self
                .client
                .fetch_entries(source, &credential, &feed.as_ref())
                .await
            {
                Ok(entries) => {
                    let saved = self
                        .store
                        .save_snapshot_success(user_id, source, feed_id, now, &entries, None)?;
                    self.rematch_snapshot_if_needed(saved.id, library_id, now)?;
                    saved
                }
                Err(error) => match error.kind {
                    SourceFetchErrorKind::InvalidArgument => {
                        return Err(SourceError::invalid(error.message))
                    }
                    SourceFetchErrorKind::Unauthorized => {
                        let message = format!(
                            "{} rejected the API key. Replace it in Settings.",
                            definition.display_name
                        );
                        self.store.save_snapshot_failure(
                            user_id,
                            source,
                            feed_id,
                            now,
                            SnapshotStatus::Stale,
                            Some("unauthorized"),
                            Some(&message),
                        )?
                    }
                    SourceFetchErrorKind::RateLimited { retry_after_secs } => {
                        let message =
                            rate_limited_message(definition.display_name, retry_after_secs);
                        self.store.save_snapshot_failure(
                            user_id,
                            source,
                            feed_id,
                            now,
                            SnapshotStatus::Failed,
                            Some("rate_limited"),
                            Some(&message),
                        )?
                    }
                    SourceFetchErrorKind::Unavailable => self.store.save_snapshot_failure(
                        user_id,
                        source,
                        feed_id,
                        now,
                        SnapshotStatus::Failed,
                        Some("network"),
                        Some(&error.message),
                    )?,
                },
            }
        } else {
            let snapshot = existing.expect("checked above");
            self.rematch_snapshot_if_needed(snapshot.id, library_id, now)?;
            snapshot
        };

        let status = SnapshotStatus::parse(&snapshot.status).ok_or_else(|| {
            SourceError::internal(format!(
                "citadel.db: unknown snapshot status '{}'",
                snapshot.status
            ))
        })?;
        let matched_book_ids = self.store.snapshot_book_ids(snapshot.id, library_id)?;
        let unmatched_entries = self.unmatched_entries(snapshot.id, library_id)?;
        Ok(PreparedSourceFeed {
            source: SourceId(source.to_string()),
            feed_id: feed_id.to_string(),
            feed_name: feed.name,
            feed_web_url: feed.web_url,
            fetched_at: snapshot.fetched_at,
            last_attempt_at: snapshot.last_attempt_at,
            status,
            error_code: snapshot.error_code,
            error_message: snapshot.error_message,
            matched_book_ids,
            unmatched_count: u32::try_from(unmatched_entries.len()).unwrap_or(u32::MAX),
            unmatched_entries,
        })
    }

    /// A shelf saved from or duplicated from another keeps its source feeds:
    /// the same feeds, in the same order, reusing the reader's snapshots.
    pub fn copy_shelf_sources(
        &self,
        user_id: &str,
        from_shelf_id: &str,
        to_shelf_id: &str,
        now: i64,
    ) -> Result<Vec<ShelfSourceStatus>, SourceError> {
        let from = self.store.get_shelf(user_id, from_shelf_id)?;
        let to = self.store.get_shelf(user_id, to_shelf_id)?;
        let records = self
            .store
            .copy_shelf_sources(user_id, from_shelf_id, to_shelf_id)?;
        if from.library_id != to.library_id {
            for record in &records {
                if let Some(snapshot) =
                    self.store
                        .snapshot(user_id, &record.source, &record.feed_id)?
                {
                    self.rematch_snapshot_if_needed(snapshot.id, &to.library_id, now)?;
                }
            }
        }
        records
            .into_iter()
            .map(|record| self.status_from_record(user_id, &to.library_id, record))
            .collect()
    }

    pub fn remove_shelf_source(
        &self,
        user_id: &str,
        shelf_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<(), SourceError> {
        Ok(self
            .store
            .remove_shelf_source(user_id, shelf_id, source, feed_id)?)
    }

    /// A manual Refresh button press, capped per user and source.
    pub async fn refresh(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
        now: i64,
    ) -> Result<SourceSnapshot, SourceError> {
        shelf_feed_source(source)?;
        let credential = match self.refresh_credential(user_id, source)? {
            Ok(credential) => credential,
            Err((code, message)) => {
                let snapshot = self.store.save_snapshot_failure(
                    user_id,
                    source,
                    feed_id,
                    now,
                    SnapshotStatus::Stale,
                    Some(code),
                    Some(&message),
                )?;
                return source_snapshot_from_record(snapshot);
            }
        };
        if let Some(retry_after) = self.store.claim_manual_refresh(
            user_id,
            source,
            now,
            MANUAL_REFRESH_LIMIT,
            MANUAL_REFRESH_WINDOW_SECONDS,
        )? {
            let retry_after = retry_after.max(1) as u64;
            return Err(SourceError::rate_limited(
                format!("You can refresh again {}.", human_retry_after(retry_after)),
                retry_after,
            ));
        }
        self.refresh_snapshot(user_id, source, feed_id, &credential, now)
            .await
    }

    /// Refreshes every feed in use that is due, one at a time.
    pub async fn refresh_due(&self, now: i64) -> Result<RefreshSummary, SourceError> {
        let due = self
            .store
            .due_feeds(now.saturating_sub(BACKGROUND_REFRESH_INTERVAL_SECONDS))?;
        let mut summary = RefreshSummary::default();
        for feed in due {
            summary.attempted += 1;
            let supported = source_definition(&feed.source).is_some_and(|definition| {
                definition.capabilities.contains(&Capability::ShelfFeeds)
            });
            if !supported {
                summary.failed += 1;
                continue;
            }
            let credential = match self.refresh_credential(&feed.user_id, &feed.source)? {
                Ok(credential) => credential,
                Err((code, message)) => {
                    self.store.save_snapshot_failure(
                        &feed.user_id,
                        &feed.source,
                        &feed.feed_id,
                        now,
                        SnapshotStatus::Stale,
                        Some(code),
                        Some(&message),
                    )?;
                    summary.failed += 1;
                    continue;
                }
            };
            match self
                .refresh_snapshot(&feed.user_id, &feed.source, &feed.feed_id, &credential, now)
                .await
            {
                Ok(snapshot) if snapshot.status == SnapshotStatus::Ok => {
                    summary.succeeded += 1;
                }
                Ok(_) => summary.failed += 1,
                Err(error) if error.code != LibraryErrorCode::Internal => {
                    summary.failed += 1;
                }
                Err(error) => return Err(error),
            }
        }
        Ok(summary)
    }

    pub fn shelf_source_status(
        &self,
        user_id: &str,
        shelf_id: &str,
    ) -> Result<Vec<ShelfSourceStatus>, SourceError> {
        let shelf = self.store.get_shelf(user_id, shelf_id)?;
        let sources = self.store.list_shelf_sources(user_id, shelf_id)?;
        sources
            .into_iter()
            .map(|source| self.status_from_record(user_id, &shelf.library_id, source))
            .collect()
    }

    pub fn shelf_source_status_for(
        &self,
        user_id: &str,
        shelf_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<ShelfSourceStatus, SourceError> {
        let shelf = self.store.get_shelf(user_id, shelf_id)?;
        let record = self
            .store
            .shelf_source(user_id, shelf_id, source, feed_id)?
            .ok_or_else(|| SourceError::not_found("That source feed isn't on this shelf."))?;
        self.status_from_record(user_id, &shelf.library_id, record)
    }

    pub fn source_book_ids(
        &self,
        user_id: &str,
        shelf_id: &str,
        library_id: &str,
    ) -> Result<Vec<String>, SourceError> {
        Ok(self.store.source_book_ids(user_id, shelf_id, library_id)?)
    }

    /// Re-matches snapshots whose library's identifiers changed. Cheap when
    /// nothing changed: the identifier hash matches and no matching runs.
    pub fn rematch_changed_libraries(&self, now: i64) -> Result<(), SourceError> {
        for library in self.store.libraries()? {
            let snapshots = self.store.snapshots_for_library(&library.id)?;
            if snapshots.is_empty() {
                continue;
            }
            let Ok(books) = load_library_identifiers(&library.path) else {
                continue;
            };
            let hash = library_hash(&books);
            let index = LibraryIndex::new(&books);
            for snapshot in snapshots {
                if self
                    .store
                    .snapshot_match_state_hash(snapshot.id, &library.id)?
                    .as_deref()
                    == Some(hash.as_str())
                {
                    continue;
                }
                let matches = match_snapshot_rows(self.store, snapshot.id, &index)?;
                self.store.replace_snapshot_matches(
                    snapshot.id,
                    &library.id,
                    &hash,
                    &matches,
                    now,
                )?;
            }
        }
        Ok(())
    }

    /// The feed named `feed_id`, from a recent listing if it is there.
    async fn find_feed(
        &self,
        source: &str,
        display_name: &str,
        credential: &str,
        feed_id: &str,
    ) -> Result<Feed, SourceError> {
        let recent = self
            .client
            .recent_feeds(source, credential)
            .await
            .map_err(|error| list_fetch_error(display_name, error))?;
        if let Some(feed) = recent.into_iter().find(|feed| feed.id == feed_id) {
            return Ok(feed);
        }
        self.client
            .list_feeds(source, credential)
            .await
            .map_err(|error| list_fetch_error(display_name, error))?
            .into_iter()
            .find(|feed| feed.id == feed_id)
            .ok_or_else(|| SourceError::invalid(format!("{display_name} has no feed '{feed_id}'.")))
    }

    fn credential(&self, user_id: &str, source: &str) -> Result<String, SourceError> {
        let definition = shelf_feed_source(source)?;
        match self
            .store
            .provider_credential_secret(self.vault, user_id, source)?
        {
            Some(crate::store::CredentialSecret::Available(secret)) => Ok(secret),
            Some(crate::store::CredentialSecret::NeedsReentry) => {
                Err(SourceError::invalid(format!(
                    "Enter your {} API key again in Settings.",
                    definition.display_name
                )))
            }
            None => Err(SourceError::invalid(format!(
                "Add your {} API key in Settings to use shelf feeds.",
                definition.display_name
            ))),
        }
    }

    fn refresh_credential(
        &self,
        user_id: &str,
        source: &str,
    ) -> Result<Result<String, (&'static str, String)>, SourceError> {
        let definition = shelf_feed_source(source)?;
        match self
            .store
            .provider_credential_secret(self.vault, user_id, source)?
        {
            Some(crate::store::CredentialSecret::Available(secret)) => Ok(Ok(secret)),
            Some(crate::store::CredentialSecret::NeedsReentry) => Ok(Err((
                "credential_unreadable",
                format!(
                    "Your {} API key can't be read. Enter it again in Settings.",
                    definition.display_name
                ),
            ))),
            None => Ok(Err((
                "credential_missing",
                format!("Add your {} API key in Settings.", definition.display_name),
            ))),
        }
    }

    async fn refresh_snapshot(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
        credential: &str,
        now: i64,
    ) -> Result<SourceSnapshot, SourceError> {
        let definition = shelf_feed_source(source)?;
        let feed_kind = self
            .store
            .user_feed_kind(user_id, source, feed_id)?
            .ok_or_else(|| SourceError::not_found("That feed isn't used by any shelf."))?;
        let kind: FeedKind = serde_json::from_str(&feed_kind).map_err(|error| {
            SourceError::internal(format!("citadel.db: bad feed kind: {error}"))
        })?;
        let feed = FeedRef {
            id: feed_id.to_string(),
            kind,
        };
        let entries = match self.client.fetch_entries(source, credential, &feed).await {
            Ok(entries) => entries,
            Err(error) => match error.kind {
                SourceFetchErrorKind::InvalidArgument => {
                    return Err(SourceError::invalid(error.message))
                }
                SourceFetchErrorKind::Unauthorized => {
                    let message = format!(
                        "{} rejected the API key. Replace it in Settings.",
                        definition.display_name
                    );
                    let snapshot = self.store.save_snapshot_failure(
                        user_id,
                        source,
                        feed_id,
                        now,
                        SnapshotStatus::Stale,
                        Some("unauthorized"),
                        Some(&message),
                    )?;
                    return source_snapshot_from_record(snapshot);
                }
                SourceFetchErrorKind::RateLimited { retry_after_secs } => {
                    let message = rate_limited_message(definition.display_name, retry_after_secs);
                    let snapshot = self.store.save_snapshot_failure(
                        user_id,
                        source,
                        feed_id,
                        now,
                        SnapshotStatus::Failed,
                        Some("rate_limited"),
                        Some(&message),
                    )?;
                    return source_snapshot_from_record(snapshot);
                }
                SourceFetchErrorKind::Unavailable => {
                    let snapshot = self.store.save_snapshot_failure(
                        user_id,
                        source,
                        feed_id,
                        now,
                        SnapshotStatus::Failed,
                        Some("network"),
                        Some(&error.message),
                    )?;
                    return source_snapshot_from_record(snapshot);
                }
            },
        };
        let snapshot = self
            .store
            .save_snapshot_success(user_id, source, feed_id, now, &entries, None)?;
        self.match_snapshot_in_libraries(snapshot.id, now)?;
        source_snapshot_from_record(snapshot)
    }

    fn match_snapshot_in_libraries(&self, snapshot_id: i32, now: i64) -> Result<(), SourceError> {
        for library_id in self.store.library_ids_for_snapshot(snapshot_id)? {
            let Ok(library) = self.store.library(&library_id) else {
                continue;
            };
            let Ok(books) = load_library_identifiers(&library.path) else {
                continue;
            };
            let index = LibraryIndex::new(&books);
            let hash = library_hash(&books);
            let matches = match_snapshot_rows(self.store, snapshot_id, &index)?;
            self.store
                .replace_snapshot_matches(snapshot_id, &library_id, &hash, &matches, now)?;
        }
        Ok(())
    }

    fn rematch_snapshot_if_needed(
        &self,
        snapshot_id: i32,
        library_id: &str,
        now: i64,
    ) -> Result<(), SourceError> {
        let library = self.store.library(library_id)?;
        let books = load_library_identifiers(&library.path).map_err(|error| {
            SourceError::unavailable(format!(
                "Couldn't read the library at {}: {error}",
                library.path
            ))
        })?;
        let hash = library_hash(&books);
        if self
            .store
            .snapshot_match_state_hash(snapshot_id, library_id)?
            .as_deref()
            == Some(hash.as_str())
        {
            return Ok(());
        }
        let index = LibraryIndex::new(&books);
        let matches = match_snapshot_rows(self.store, snapshot_id, &index)?;
        self.store
            .replace_snapshot_matches(snapshot_id, library_id, &hash, &matches, now)?;
        Ok(())
    }

    fn unmatched_entries(
        &self,
        snapshot_id: i32,
        library_id: &str,
    ) -> Result<Vec<UnmatchedSourceEntry>, SourceError> {
        let unmatched = self
            .store
            .snapshot_unmatched_entries(snapshot_id, library_id)?;
        unmatched
            .into_iter()
            .map(|entry| {
                let authors: Vec<String> =
                    serde_json::from_str(&entry.authors_json).map_err(|error| {
                        SourceError::internal(format!(
                            "citadel.db: invalid snapshot authors: {error}"
                        ))
                    })?;
                Ok(UnmatchedSourceEntry {
                    entry_id: entry.entry_id,
                    title: entry.title,
                    authors,
                    added_at: entry.added_at,
                    position: entry.position,
                    web_url: entry.web_url,
                })
            })
            .collect()
    }

    fn status_from_record(
        &self,
        user_id: &str,
        library_id: &str,
        record: crate::store::ShelfSourceRecord,
    ) -> Result<ShelfSourceStatus, SourceError> {
        let snapshot = self
            .store
            .snapshot(user_id, &record.source, &record.feed_id)?;
        let (
            fetched_at,
            last_attempt_at,
            status,
            error_code,
            error_message,
            matched_book_ids,
            unmatched_entries,
        ) = match snapshot {
            Some(snapshot) => {
                let status = SnapshotStatus::parse(&snapshot.status).ok_or_else(|| {
                    SourceError::internal(format!(
                        "citadel.db: unknown snapshot status '{}'",
                        snapshot.status
                    ))
                })?;
                let matched_book_ids = self.store.snapshot_book_ids(snapshot.id, library_id)?;
                let unmatched_entries = self.unmatched_entries(snapshot.id, library_id)?;
                (
                    snapshot.fetched_at,
                    snapshot.last_attempt_at,
                    status,
                    snapshot.error_code,
                    snapshot.error_message,
                    matched_book_ids,
                    unmatched_entries,
                )
            }
            None => (
                None,
                0,
                SnapshotStatus::Failed,
                Some("missing".to_string()),
                Some("No snapshot yet.".to_string()),
                Vec::new(),
                Vec::new(),
            ),
        };
        Ok(ShelfSourceStatus {
            id: record.id,
            shelf_id: record.shelf_id,
            source: SourceId(record.source),
            feed_id: record.feed_id,
            feed_name: record.feed_name,
            feed_web_url: record.feed_web_url,
            position: record.position,
            created_at: record.created_at,
            fetched_at,
            last_attempt_at,
            status,
            error_code,
            error_message,
            matched_book_ids,
            unmatched_entries,
        })
    }
}

pub fn resolve_query_sources(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
    query: &mut crate::contracts::LibraryBookQuery,
) -> Result<(), LibraryError> {
    if let Some(shelf_id) = query.source_shelf_id.take() {
        let ids = store.source_book_ids(user_id, &shelf_id, library_id)?;
        query.source_book_ids.extend(ids);
    }
    let draft_feeds: Vec<SourceFeedRef> = std::mem::take(&mut query.draft_source_feeds);
    for feed in draft_feeds {
        if let Some(snapshot) = store.snapshot(user_id, &feed.source.0, &feed.feed_id)? {
            query
                .source_book_ids
                .extend(store.snapshot_book_ids(snapshot.id, library_id)?);
        }
    }
    query.source_book_ids.sort();
    query.source_book_ids.dedup();
    Ok(())
}

fn human_retry_after(seconds: u64) -> String {
    if seconds < 90 {
        "in a minute".to_string()
    } else {
        let minutes = seconds.div_ceil(60);
        format!("in about {minutes} minutes")
    }
}

fn rate_limited_message(display_name: &str, retry_after_secs: u64) -> String {
    format!(
        "{display_name} is busy. Try again {}.",
        human_retry_after(retry_after_secs.max(1))
    )
}

fn shelf_feed_source(source: &str) -> Result<&'static super::SourceDefinition, SourceError> {
    let definition = source_definition(source)
        .ok_or_else(|| SourceError::invalid(format!("Unknown source '{source}'.")))?;
    if !definition.capabilities.contains(&Capability::ShelfFeeds) {
        return Err(SourceError::invalid(format!(
            "{} doesn't offer shelf feeds.",
            definition.display_name
        )));
    }
    Ok(definition)
}

fn list_fetch_error(display_name: &str, error: SourceFetchError) -> SourceError {
    match error.kind {
        SourceFetchErrorKind::Unauthorized => SourceError::invalid(format!(
            "{} rejected the API key. Replace it in Settings.",
            display_name
        )),
        SourceFetchErrorKind::RateLimited { retry_after_secs } => SourceError::rate_limited(
            rate_limited_message(display_name, retry_after_secs),
            retry_after_secs.max(1),
        ),
        SourceFetchErrorKind::Unavailable => SourceError::unavailable(error.message),
        SourceFetchErrorKind::InvalidArgument => SourceError::invalid(error.message),
    }
}

fn source_snapshot_from_record(record: SnapshotRecord) -> Result<SourceSnapshot, SourceError> {
    let status = SnapshotStatus::parse(&record.status).ok_or_else(|| {
        SourceError::internal(format!(
            "citadel.db: unknown snapshot status '{}'",
            record.status
        ))
    })?;
    Ok(SourceSnapshot {
        source: SourceId(record.source),
        feed_id: record.feed_id,
        fetched_at: record.fetched_at,
        last_attempt_at: record.last_attempt_at,
        status,
        error_code: record.error_code,
        error_message: record.error_message,
    })
}

fn library_hash(books: &[LibraryBookIdentifiers]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"citadel/library-identifiers/v1\0");
    let mut books: Vec<&LibraryBookIdentifiers> = books.iter().collect();
    books.sort_by(|a, b| a.0.cmp(&b.0));
    for (book_id, identifiers) in books {
        hasher.update((book_id.len() as u64).to_le_bytes());
        hasher.update(book_id.as_bytes());
        let mut identifiers: Vec<(&str, &str)> = identifiers
            .iter()
            .map(|(label, value)| (label.as_str(), value.as_str()))
            .collect();
        identifiers.sort_unstable();
        hasher.update((identifiers.len() as u64).to_le_bytes());
        for (label, value) in identifiers {
            hasher.update((label.len() as u64).to_le_bytes());
            hasher.update(label.as_bytes());
            hasher.update((value.len() as u64).to_le_bytes());
            hasher.update(value.as_bytes());
        }
    }
    let digest = hasher.finalize();
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn match_snapshot_rows(
    store: &CitadelStore,
    snapshot_id: i32,
    index: &LibraryIndex,
) -> Result<Vec<(String, String)>, SourceError> {
    const KINDS: [IdentifierKind; 6] = [
        IdentifierKind::HardcoverSlug,
        IdentifierKind::HardcoverId,
        IdentifierKind::Isbn,
        IdentifierKind::Asin,
        IdentifierKind::Goodreads,
        IdentifierKind::OpenLibrary,
    ];
    let mut pairs = BTreeSet::new();
    let mut matched = BTreeMap::new();
    for kind in KINDS {
        for (entry_id, value) in store.snapshot_identifiers_by_kind(snapshot_id, kind.as_str())? {
            matched.clear();
            index.match_identifier(
                &Identifier {
                    kind,
                    value: value.clone(),
                },
                &mut matched,
            );
            for book_id in matched.keys() {
                pairs.insert((entry_id.clone(), book_id.clone()));
            }
        }
    }
    Ok(pairs.into_iter().collect())
}

/// Opens a library and returns its identifier hash; for tests and hosts.
pub fn library_identifiers_hash(path: impl AsRef<Path>) -> Result<String, SourceError> {
    let books = load_library_identifiers(path)
        .map_err(|error| SourceError::unavailable(format!("Couldn't read the library: {error}")))?;
    Ok(library_hash(&books))
}

#[cfg(test)]
mod tests {
    use super::{human_retry_after, rate_limited_message};

    #[test]
    fn manual_refresh_cap_messages_use_human_time() {
        assert_eq!(human_retry_after(1), "in a minute");
        assert_eq!(human_retry_after(89), "in a minute");
        assert_eq!(human_retry_after(90), "in about 2 minutes");
        assert_eq!(human_retry_after(300), "in about 5 minutes");
        assert_eq!(human_retry_after(582), "in about 10 minutes");
    }

    #[test]
    fn feed_rate_limit_messages_are_plain_sentences() {
        assert_eq!(
            rate_limited_message("Hardcover", 60),
            "Hardcover is busy. Try again in a minute."
        );
        assert_eq!(
            rate_limited_message("Hardcover", 0),
            "Hardcover is busy. Try again in a minute."
        );
        assert_eq!(
            rate_limited_message("Hardcover", 300),
            "Hardcover is busy. Try again in about 5 minutes."
        );
    }
}
