//! Linked shelf sources, per-reader feed snapshots, identifiers and cached
//! library matches in `citadel.db` (ADR 0023, ADR 0024).
use std::collections::BTreeSet;

use diesel::{
    prelude::*,
    sql_types::{BigInt, Integer as SqlInteger, Text as SqlText},
    sqlite::SqliteConnection,
};

use super::{
    schema::{
        shelf_sources, shelves, snapshot_entries, snapshot_identifiers, source_manual_refreshes,
        source_match_states, source_matches, source_snapshots,
    },
    CitadelStore, Result, StoreError,
};
use crate::contracts::{FeedEntry, SnapshotStatus};

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShelfSourceRecord {
    pub id: String,
    pub shelf_id: String,
    pub source: String,
    pub feed_id: String,
    pub feed_kind: String,
    pub feed_name: String,
    pub feed_web_url: Option<String>,
    pub position: i32,
    pub created_at: i64,
}

#[derive(Clone, Debug)]
pub struct NewShelfSourceRecord {
    pub id: String,
    pub source: String,
    pub feed_id: String,
    pub feed_kind: String,
    pub feed_name: String,
    pub feed_web_url: Option<String>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SnapshotRecord {
    pub id: i32,
    pub user_id: String,
    pub source: String,
    pub feed_id: String,
    pub fetched_at: Option<i64>,
    pub last_attempt_at: i64,
    pub status: String,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub etag: Option<String>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SnapshotEntryRecord {
    pub entry_id: String,
    pub title: String,
    pub authors_json: String,
    pub added_at: Option<String>,
    pub position: Option<i64>,
    pub web_url: Option<String>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShelfSourceMatchRecord {
    pub source: String,
    pub feed_id: String,
    pub feed_name: String,
    pub feed_web_url: Option<String>,
    pub entry_title: String,
    pub entry_web_url: Option<String>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DueFeedRecord {
    pub user_id: String,
    pub source: String,
    pub feed_id: String,
}

type ShelfSourceRow = (
    String,
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    i32,
    i64,
);

type SnapshotEntryRow = (
    String,
    String,
    String,
    Option<String>,
    Option<i64>,
    Option<String>,
);

fn shelf_source_from_row(row: ShelfSourceRow) -> ShelfSourceRecord {
    let (id, shelf_id, source, feed_id, feed_kind, feed_name, feed_web_url, position, created_at) =
        row;
    ShelfSourceRecord {
        id,
        shelf_id,
        source,
        feed_id,
        feed_kind,
        feed_name,
        feed_web_url,
        position,
        created_at,
    }
}

const SHELF_SOURCE_COLUMNS: (
    shelf_sources::id,
    shelf_sources::shelf_id,
    shelf_sources::source,
    shelf_sources::feed_id,
    shelf_sources::feed_kind,
    shelf_sources::feed_name,
    shelf_sources::feed_web_url,
    shelf_sources::position,
    shelf_sources::created_at,
) = (
    shelf_sources::id,
    shelf_sources::shelf_id,
    shelf_sources::source,
    shelf_sources::feed_id,
    shelf_sources::feed_kind,
    shelf_sources::feed_name,
    shelf_sources::feed_web_url,
    shelf_sources::position,
    shelf_sources::created_at,
);

type SnapshotRow = (
    i32,
    String,
    String,
    String,
    Option<i64>,
    i64,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
);

const SNAPSHOT_COLUMNS: (
    source_snapshots::id,
    source_snapshots::user_id,
    source_snapshots::source,
    source_snapshots::feed_id,
    source_snapshots::fetched_at,
    source_snapshots::last_attempt_at,
    source_snapshots::status,
    source_snapshots::error_code,
    source_snapshots::error_message,
    source_snapshots::etag,
) = (
    source_snapshots::id,
    source_snapshots::user_id,
    source_snapshots::source,
    source_snapshots::feed_id,
    source_snapshots::fetched_at,
    source_snapshots::last_attempt_at,
    source_snapshots::status,
    source_snapshots::error_code,
    source_snapshots::error_message,
    source_snapshots::etag,
);

fn snapshot_from_row(row: SnapshotRow) -> SnapshotRecord {
    let (
        id,
        user_id,
        source,
        feed_id,
        fetched_at,
        last_attempt_at,
        status,
        error_code,
        error_message,
        etag,
    ) = row;
    SnapshotRecord {
        id,
        user_id,
        source,
        feed_id,
        fetched_at,
        last_attempt_at,
        status,
        error_code,
        error_message,
        etag,
    }
}

fn validate_text(value: &str, what: &str) -> Result<String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(StoreError::Invalid(format!("{what} cannot be empty.")));
    }
    if value.chars().any(char::is_control) {
        return Err(StoreError::Invalid(format!(
            "{what} can't contain control characters."
        )));
    }
    Ok(value.to_string())
}

fn shelf_library(
    connection: &mut SqliteConnection,
    user_id: &str,
    shelf_id: &str,
) -> Result<String> {
    shelves::table
        .filter(shelves::id.eq(shelf_id))
        .filter(shelves::user_id.eq(user_id))
        .select(shelves::library_id)
        .first(connection)
        .optional()?
        .ok_or_else(|| StoreError::NotFound(format!("No shelf with ID '{shelf_id}'.")))
}

fn next_source_position(connection: &mut SqliteConnection, shelf_id: &str) -> Result<i32> {
    let max: Option<i32> = shelf_sources::table
        .filter(shelf_sources::shelf_id.eq(shelf_id))
        .select(diesel::dsl::max(shelf_sources::position))
        .first(connection)?;
    Ok(max.map_or(0, |max| max + 1))
}

fn compact_source_positions(connection: &mut SqliteConnection, shelf_id: &str) -> Result<()> {
    let ids: Vec<String> = shelf_sources::table
        .filter(shelf_sources::shelf_id.eq(shelf_id))
        .order((shelf_sources::position, shelf_sources::created_at))
        .select(shelf_sources::id)
        .load(connection)?;
    for (index, id) in ids.into_iter().enumerate() {
        let position = i32::try_from(index).unwrap_or(i32::MAX);
        diesel::update(shelf_sources::table.filter(shelf_sources::id.eq(&id)))
            .set(shelf_sources::position.eq(position))
            .execute(connection)?;
    }
    Ok(())
}

pub(super) fn cleanup_orphan_snapshots(
    connection: &mut SqliteConnection,
    user_id: &str,
) -> Result<()> {
    diesel::sql_query(
        "DELETE FROM source_snapshots \
         WHERE user_id = ? AND NOT EXISTS ( \
             SELECT 1 FROM shelf_sources ss \
             JOIN shelves s ON s.id = ss.shelf_id \
             WHERE s.user_id = source_snapshots.user_id \
               AND ss.source = source_snapshots.source \
               AND ss.feed_id = source_snapshots.feed_id \
         )",
    )
    .bind::<SqlText, _>(user_id)
    .execute(connection)?;
    Ok(())
}

pub(super) fn cleanup_orphan_snapshots_all(connection: &mut SqliteConnection) -> Result<()> {
    diesel::sql_query(
        "DELETE FROM source_snapshots WHERE NOT EXISTS ( \
             SELECT 1 FROM shelf_sources ss \
             JOIN shelves s ON s.id = ss.shelf_id \
             WHERE s.user_id = source_snapshots.user_id \
               AND ss.source = source_snapshots.source \
               AND ss.feed_id = source_snapshots.feed_id \
         )",
    )
    .execute(connection)?;
    Ok(())
}

fn snapshot_entries_for(
    connection: &mut SqliteConnection,
    snapshot_id: i32,
) -> Result<Vec<SnapshotEntryRecord>> {
    let rows: Vec<SnapshotEntryRow> = snapshot_entries::table
        .filter(snapshot_entries::snapshot_id.eq(snapshot_id))
        .order((
            snapshot_entries::position,
            snapshot_entries::added_at,
            snapshot_entries::entry_id,
        ))
        .select((
            snapshot_entries::entry_id,
            snapshot_entries::title,
            snapshot_entries::authors_json,
            snapshot_entries::added_at,
            snapshot_entries::position,
            snapshot_entries::web_url,
        ))
        .load(connection)?;
    Ok(rows
        .into_iter()
        .map(
            |(entry_id, title, authors_json, added_at, position, web_url)| SnapshotEntryRecord {
                entry_id,
                title,
                authors_json,
                added_at,
                position,
                web_url,
            },
        )
        .collect())
}

const CHUNK_ROWS: usize = 500;

#[derive(QueryableByName)]
struct FeedKindRow {
    #[diesel(sql_type = SqlText)]
    feed_kind: String,
}

fn last_insert_rowid(connection: &mut SqliteConnection) -> Result<i32> {
    #[derive(QueryableByName)]
    struct Row {
        #[diesel(sql_type = SqlInteger)]
        id: i32,
    }
    Ok(diesel::sql_query("SELECT last_insert_rowid() AS id")
        .get_result::<Row>(connection)?
        .id)
}

impl CitadelStore {
    pub fn list_shelf_sources(
        &self,
        user_id: &str,
        shelf_id: &str,
    ) -> Result<Vec<ShelfSourceRecord>> {
        let mut connection = self.connection();
        shelf_library(&mut connection, user_id, shelf_id)?;
        let rows: Vec<ShelfSourceRow> = shelf_sources::table
            .filter(shelf_sources::shelf_id.eq(shelf_id))
            .order((shelf_sources::position, shelf_sources::created_at))
            .select(SHELF_SOURCE_COLUMNS)
            .load(&mut *connection)?;
        Ok(rows.into_iter().map(shelf_source_from_row).collect())
    }

    pub fn shelf_source(
        &self,
        user_id: &str,
        shelf_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<Option<ShelfSourceRecord>> {
        let mut connection = self.connection();
        shelf_library(&mut connection, user_id, shelf_id)?;
        let row: Option<ShelfSourceRow> = shelf_sources::table
            .filter(shelf_sources::shelf_id.eq(shelf_id))
            .filter(shelf_sources::source.eq(source))
            .filter(shelf_sources::feed_id.eq(feed_id))
            .select(SHELF_SOURCE_COLUMNS)
            .first(&mut *connection)
            .optional()?;
        Ok(row.map(shelf_source_from_row))
    }

    pub fn add_shelf_source(
        &self,
        user_id: &str,
        shelf_id: &str,
        input: NewShelfSourceRecord,
    ) -> Result<ShelfSourceRecord> {
        let id = validate_text(&input.id, "Shelf source ID")?;
        let source = validate_text(&input.source, "Source")?;
        let feed_id = validate_text(&input.feed_id, "Feed ID")?;
        let feed_name = validate_text(&input.feed_name, "Feed name")?;
        let feed_kind = validate_text(&input.feed_kind, "Feed kind")?;
        let now = super::unix_now();
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            shelf_library(connection, user_id, shelf_id)?;
            let exists: bool = diesel::select(diesel::dsl::exists(
                shelf_sources::table
                    .filter(shelf_sources::shelf_id.eq(shelf_id))
                    .filter(shelf_sources::source.eq(&source))
                    .filter(shelf_sources::feed_id.eq(&feed_id)),
            ))
            .get_result(connection)?;
            if exists {
                return Err(StoreError::Conflict(
                    "That source feed is already on this shelf.".into(),
                ));
            }
            let position = next_source_position(connection, shelf_id)?;
            diesel::insert_into(shelf_sources::table)
                .values((
                    shelf_sources::id.eq(&id),
                    shelf_sources::shelf_id.eq(shelf_id),
                    shelf_sources::source.eq(&source),
                    shelf_sources::feed_id.eq(&feed_id),
                    shelf_sources::feed_kind.eq(&feed_kind),
                    shelf_sources::feed_name.eq(&feed_name),
                    shelf_sources::feed_web_url.eq(input.feed_web_url.as_deref()),
                    shelf_sources::position.eq(position),
                    shelf_sources::created_at.eq(now),
                ))
                .execute(connection)
                .map_err(|error| match error {
                    diesel::result::Error::DatabaseError(
                        diesel::result::DatabaseErrorKind::UniqueViolation,
                        _,
                    ) => StoreError::Conflict("That source feed is already on this shelf.".into()),
                    error => error.into(),
                })?;
            let row: ShelfSourceRow = shelf_sources::table
                .filter(shelf_sources::id.eq(&id))
                .select(SHELF_SOURCE_COLUMNS)
                .first(connection)?;
            Ok(shelf_source_from_row(row))
        })
    }

    /// Links `to_shelf_id` to every feed `from_shelf_id` uses, in the same
    /// order, after any feeds it already has. Both shelves are the reader's;
    /// the feeds' snapshots are shared, so nothing is fetched.
    pub fn copy_shelf_sources(
        &self,
        user_id: &str,
        from_shelf_id: &str,
        to_shelf_id: &str,
    ) -> Result<Vec<ShelfSourceRecord>> {
        let now = super::unix_now();
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            shelf_library(connection, user_id, from_shelf_id)?;
            shelf_library(connection, user_id, to_shelf_id)?;
            let from: Vec<ShelfSourceRow> = shelf_sources::table
                .filter(shelf_sources::shelf_id.eq(from_shelf_id))
                .order((shelf_sources::position, shelf_sources::created_at))
                .select(SHELF_SOURCE_COLUMNS)
                .load(connection)?;
            for row in from.into_iter().map(shelf_source_from_row) {
                let exists: bool = diesel::select(diesel::dsl::exists(
                    shelf_sources::table
                        .filter(shelf_sources::shelf_id.eq(to_shelf_id))
                        .filter(shelf_sources::source.eq(&row.source))
                        .filter(shelf_sources::feed_id.eq(&row.feed_id)),
                ))
                .get_result(connection)?;
                if exists {
                    continue;
                }
                let position = next_source_position(connection, to_shelf_id)?;
                diesel::insert_into(shelf_sources::table)
                    .values((
                        shelf_sources::id.eq(uuid::Uuid::new_v4().to_string()),
                        shelf_sources::shelf_id.eq(to_shelf_id),
                        shelf_sources::source.eq(&row.source),
                        shelf_sources::feed_id.eq(&row.feed_id),
                        shelf_sources::feed_kind.eq(&row.feed_kind),
                        shelf_sources::feed_name.eq(&row.feed_name),
                        shelf_sources::feed_web_url.eq(row.feed_web_url.as_deref()),
                        shelf_sources::position.eq(position),
                        shelf_sources::created_at.eq(now),
                    ))
                    .execute(connection)?;
            }
            let rows: Vec<ShelfSourceRow> = shelf_sources::table
                .filter(shelf_sources::shelf_id.eq(to_shelf_id))
                .order((shelf_sources::position, shelf_sources::created_at))
                .select(SHELF_SOURCE_COLUMNS)
                .load(connection)?;
            Ok(rows.into_iter().map(shelf_source_from_row).collect())
        })
    }

    pub fn remove_shelf_source(
        &self,
        user_id: &str,
        shelf_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<()> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            shelf_library(connection, user_id, shelf_id)?;
            let deleted = diesel::delete(
                shelf_sources::table
                    .filter(shelf_sources::shelf_id.eq(shelf_id))
                    .filter(shelf_sources::source.eq(source))
                    .filter(shelf_sources::feed_id.eq(feed_id)),
            )
            .execute(connection)?;
            if deleted == 0 {
                return Err(StoreError::NotFound(
                    "That source feed isn't on this shelf.".into(),
                ));
            }
            compact_source_positions(connection, shelf_id)?;
            cleanup_orphan_snapshots(connection, user_id)?;
            Ok(())
        })
    }

    pub fn snapshot(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<Option<SnapshotRecord>> {
        let row: Option<SnapshotRow> = source_snapshots::table
            .filter(source_snapshots::user_id.eq(user_id))
            .filter(source_snapshots::source.eq(source))
            .filter(source_snapshots::feed_id.eq(feed_id))
            .select(SNAPSHOT_COLUMNS)
            .first(&mut *self.connection())
            .optional()?;
        Ok(row.map(snapshot_from_row))
    }

    pub fn snapshot_entries(&self, snapshot_id: i32) -> Result<Vec<SnapshotEntryRecord>> {
        snapshot_entries_for(&mut self.connection(), snapshot_id)
    }

    pub fn snapshot_unmatched_entries(
        &self,
        snapshot_id: i32,
        library_id: &str,
    ) -> Result<Vec<SnapshotEntryRecord>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            entry_id: String,
            #[diesel(sql_type = SqlText)]
            title: String,
            #[diesel(sql_type = SqlText)]
            authors_json: String,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            added_at: Option<String>,
            #[diesel(sql_type = diesel::sql_types::Nullable<BigInt>)]
            position: Option<i64>,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            web_url: Option<String>,
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT e.entry_id, e.title, e.authors_json, e.added_at, e.position, e.web_url \
             FROM snapshot_entries e \
             WHERE e.snapshot_id = ? \
               AND NOT EXISTS ( \
                   SELECT 1 FROM source_matches m \
                   WHERE m.snapshot_id = e.snapshot_id \
                     AND m.library_id = ? \
                     AND m.entry_id = e.entry_id \
               ) \
             ORDER BY e.position IS NULL, e.position, e.added_at, e.entry_id",
        )
        .bind::<SqlInteger, _>(snapshot_id)
        .bind::<SqlText, _>(library_id)
        .load(&mut *self.connection())?;
        Ok(rows
            .into_iter()
            .map(|row| SnapshotEntryRecord {
                entry_id: row.entry_id,
                title: row.title,
                authors_json: row.authors_json,
                added_at: row.added_at,
                position: row.position,
                web_url: row.web_url,
            })
            .collect())
    }

    pub fn snapshot_identifiers_by_kind(
        &self,
        snapshot_id: i32,
        kind: &str,
    ) -> Result<Vec<(String, String)>> {
        Ok(snapshot_identifiers::table
            .filter(snapshot_identifiers::snapshot_id.eq(snapshot_id))
            .filter(snapshot_identifiers::kind.eq(kind))
            .order((snapshot_identifiers::entry_id, snapshot_identifiers::value))
            .select((snapshot_identifiers::entry_id, snapshot_identifiers::value))
            .load(&mut *self.connection())?)
    }

    pub fn save_snapshot_success(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
        now: i64,
        entries: &[FeedEntry],
        etag: Option<&str>,
    ) -> Result<SnapshotRecord> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let existing_id: Option<i32> = source_snapshots::table
                .filter(source_snapshots::user_id.eq(user_id))
                .filter(source_snapshots::source.eq(source))
                .filter(source_snapshots::feed_id.eq(feed_id))
                .select(source_snapshots::id)
                .first(connection)
                .optional()?;
            let snapshot_id = match existing_id {
                Some(id) => {
                    diesel::update(source_snapshots::table.filter(source_snapshots::id.eq(id)))
                        .set((
                            source_snapshots::fetched_at.eq(Some(now)),
                            source_snapshots::last_attempt_at.eq(now),
                            source_snapshots::status.eq(SnapshotStatus::Ok.as_str()),
                            source_snapshots::error_code.eq(None::<String>),
                            source_snapshots::error_message.eq(None::<String>),
                            source_snapshots::etag.eq(etag),
                        ))
                        .execute(connection)?;
                    diesel::delete(
                        snapshot_entries::table.filter(snapshot_entries::snapshot_id.eq(id)),
                    )
                    .execute(connection)?;
                    diesel::delete(
                        source_match_states::table.filter(source_match_states::snapshot_id.eq(id)),
                    )
                    .execute(connection)?;
                    id
                }
                None => {
                    diesel::insert_into(source_snapshots::table)
                        .values((
                            source_snapshots::user_id.eq(user_id),
                            source_snapshots::source.eq(source),
                            source_snapshots::feed_id.eq(feed_id),
                            source_snapshots::fetched_at.eq(Some(now)),
                            source_snapshots::last_attempt_at.eq(now),
                            source_snapshots::status.eq(SnapshotStatus::Ok.as_str()),
                            source_snapshots::error_code.eq(None::<String>),
                            source_snapshots::error_message.eq(None::<String>),
                            source_snapshots::etag.eq(etag),
                        ))
                        .execute(connection)?;
                    last_insert_rowid(connection)?
                }
            };

            let mut seen_entries = BTreeSet::new();
            let mut entry_rows = Vec::new();
            let mut identifier_rows = BTreeSet::new();
            for entry in entries {
                if !seen_entries.insert(entry.id.clone()) {
                    continue;
                }
                let authors_json = serde_json::to_string(&entry.authors).map_err(|error| {
                    StoreError::Storage(format!("citadel.db: could not encode authors: {error}"))
                })?;
                entry_rows.push((
                    snapshot_entries::snapshot_id.eq(snapshot_id),
                    snapshot_entries::entry_id.eq(entry.id.clone()),
                    snapshot_entries::title.eq(entry.title.clone()),
                    snapshot_entries::authors_json.eq(authors_json),
                    snapshot_entries::added_at.eq(entry.added_at.clone()),
                    snapshot_entries::position.eq(entry.position),
                    snapshot_entries::web_url.eq(entry.web_url.clone()),
                ));
                for identifier in &entry.identifiers {
                    identifier_rows.insert((
                        entry.id.clone(),
                        identifier.kind.as_str().to_string(),
                        identifier.value.clone(),
                    ));
                }
            }
            for chunk in entry_rows.chunks(CHUNK_ROWS) {
                diesel::insert_into(snapshot_entries::table)
                    .values(chunk)
                    .execute(connection)?;
            }
            let identifier_rows: Vec<_> = identifier_rows
                .into_iter()
                .map(|(entry_id, kind, value)| {
                    (
                        snapshot_identifiers::snapshot_id.eq(snapshot_id),
                        snapshot_identifiers::entry_id.eq(entry_id),
                        snapshot_identifiers::kind.eq(kind),
                        snapshot_identifiers::value.eq(value),
                    )
                })
                .collect();
            for chunk in identifier_rows.chunks(CHUNK_ROWS) {
                diesel::insert_into(snapshot_identifiers::table)
                    .values(chunk)
                    .on_conflict_do_nothing()
                    .execute(connection)?;
            }
            let row: SnapshotRow = source_snapshots::table
                .filter(source_snapshots::id.eq(snapshot_id))
                .select(SNAPSHOT_COLUMNS)
                .first(connection)?;
            Ok(snapshot_from_row(row))
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_snapshot_failure(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
        now: i64,
        status: SnapshotStatus,
        error_code: Option<&str>,
        error_message: Option<&str>,
    ) -> Result<SnapshotRecord> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let existing_id: Option<i32> = source_snapshots::table
                .filter(source_snapshots::user_id.eq(user_id))
                .filter(source_snapshots::source.eq(source))
                .filter(source_snapshots::feed_id.eq(feed_id))
                .select(source_snapshots::id)
                .first(connection)
                .optional()?;
            let snapshot_id = match existing_id {
                Some(id) => {
                    diesel::update(source_snapshots::table.filter(source_snapshots::id.eq(id)))
                        .set((
                            source_snapshots::last_attempt_at.eq(now),
                            source_snapshots::status.eq(status.as_str()),
                            source_snapshots::error_code.eq(error_code),
                            source_snapshots::error_message.eq(error_message),
                        ))
                        .execute(connection)?;
                    id
                }
                None => {
                    diesel::insert_into(source_snapshots::table)
                        .values((
                            source_snapshots::user_id.eq(user_id),
                            source_snapshots::source.eq(source),
                            source_snapshots::feed_id.eq(feed_id),
                            source_snapshots::fetched_at.eq(None::<i64>),
                            source_snapshots::last_attempt_at.eq(now),
                            source_snapshots::status.eq(status.as_str()),
                            source_snapshots::error_code.eq(error_code),
                            source_snapshots::error_message.eq(error_message),
                            source_snapshots::etag.eq(None::<String>),
                        ))
                        .execute(connection)?;
                    last_insert_rowid(connection)?
                }
            };
            let row: SnapshotRow = source_snapshots::table
                .filter(source_snapshots::id.eq(snapshot_id))
                .select(SNAPSHOT_COLUMNS)
                .first(connection)?;
            Ok(snapshot_from_row(row))
        })
    }

    pub fn snapshot_match_state_hash(
        &self,
        snapshot_id: i32,
        library_id: &str,
    ) -> Result<Option<String>> {
        Ok(source_match_states::table
            .filter(source_match_states::snapshot_id.eq(snapshot_id))
            .filter(source_match_states::library_id.eq(library_id))
            .select(source_match_states::library_hash)
            .first(&mut *self.connection())
            .optional()?)
    }

    pub fn replace_snapshot_matches(
        &self,
        snapshot_id: i32,
        library_id: &str,
        library_hash: &str,
        matches: &[(String, String)],
        now: i64,
    ) -> Result<()> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            diesel::delete(
                source_matches::table
                    .filter(source_matches::snapshot_id.eq(snapshot_id))
                    .filter(source_matches::library_id.eq(library_id)),
            )
            .execute(connection)?;
            let rows: Vec<_> = matches
                .iter()
                .map(|(entry_id, book_id)| {
                    (
                        source_matches::snapshot_id.eq(snapshot_id),
                        source_matches::library_id.eq(library_id),
                        source_matches::entry_id.eq(entry_id.clone()),
                        source_matches::book_id.eq(book_id.clone()),
                        source_matches::matched_at.eq(now),
                    )
                })
                .collect();
            for chunk in rows.chunks(CHUNK_ROWS) {
                diesel::insert_into(source_matches::table)
                    .values(chunk)
                    .on_conflict_do_nothing()
                    .execute(connection)?;
            }
            diesel::replace_into(source_match_states::table)
                .values((
                    source_match_states::snapshot_id.eq(snapshot_id),
                    source_match_states::library_id.eq(library_id),
                    source_match_states::library_hash.eq(library_hash),
                    source_match_states::matched_at.eq(now),
                ))
                .execute(connection)?;
            Ok(())
        })
    }

    pub fn user_feed_kind(
        &self,
        user_id: &str,
        source: &str,
        feed_id: &str,
    ) -> Result<Option<String>> {
        let mut connection = self.connection();
        let row: Option<String> = diesel::sql_query(
            "SELECT ss.feed_kind AS feed_kind \
             FROM shelf_sources ss \
             JOIN shelves s ON s.id = ss.shelf_id \
             WHERE s.user_id = ? AND ss.source = ? AND ss.feed_id = ? \
             LIMIT 1",
        )
        .bind::<SqlText, _>(user_id)
        .bind::<SqlText, _>(source)
        .bind::<SqlText, _>(feed_id)
        .get_result::<FeedKindRow>(&mut *connection)
        .optional()?
        .map(|row| row.feed_kind);
        Ok(row)
    }

    pub fn snapshot_book_ids(&self, snapshot_id: i32, library_id: &str) -> Result<Vec<String>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            book_id: String,
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT DISTINCT book_id \
             FROM source_matches \
             WHERE snapshot_id = ? AND library_id = ? \
             ORDER BY CAST(book_id AS INTEGER), book_id",
        )
        .bind::<SqlInteger, _>(snapshot_id)
        .bind::<SqlText, _>(library_id)
        .load(&mut *self.connection())?;
        Ok(rows.into_iter().map(|row| row.book_id).collect())
    }

    pub fn source_book_ids(
        &self,
        user_id: &str,
        shelf_id: &str,
        library_id: &str,
    ) -> Result<Vec<String>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            book_id: String,
        }
        let mut connection = self.connection();
        let shelf_library_id = shelf_library(&mut connection, user_id, shelf_id)?;
        if shelf_library_id != library_id {
            return Err(StoreError::NotFound(format!(
                "No shelf with ID '{shelf_id}' in this library."
            )));
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT DISTINCT m.book_id AS book_id \
             FROM shelf_sources ss \
             JOIN source_snapshots sn \
               ON sn.user_id = ? AND sn.source = ss.source AND sn.feed_id = ss.feed_id \
             JOIN source_matches m \
               ON m.snapshot_id = sn.id AND m.library_id = ? \
             WHERE ss.shelf_id = ? \
             ORDER BY CAST(m.book_id AS INTEGER), m.book_id",
        )
        .bind::<SqlText, _>(user_id)
        .bind::<SqlText, _>(library_id)
        .bind::<SqlText, _>(shelf_id)
        .load(&mut *connection)?;
        Ok(rows.into_iter().map(|row| row.book_id).collect())
    }

    pub fn shelf_source_match_for_book(
        &self,
        user_id: &str,
        shelf_id: &str,
        library_id: &str,
        book_id: &str,
    ) -> Result<Option<ShelfSourceMatchRecord>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            source: String,
            #[diesel(sql_type = SqlText)]
            feed_id: String,
            #[diesel(sql_type = SqlText)]
            feed_name: String,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            feed_web_url: Option<String>,
            #[diesel(sql_type = SqlText)]
            entry_title: String,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            entry_web_url: Option<String>,
        }
        let mut connection = self.connection();
        let shelf_library_id = shelf_library(&mut connection, user_id, shelf_id)?;
        if shelf_library_id != library_id {
            return Err(StoreError::NotFound(format!(
                "No shelf with ID '{shelf_id}' in this library."
            )));
        }
        let row: Option<Row> = diesel::sql_query(
            "SELECT ss.source AS source, ss.feed_id AS feed_id, ss.feed_name AS feed_name, \
                    ss.feed_web_url AS feed_web_url, e.title AS entry_title, \
                    e.web_url AS entry_web_url \
             FROM shelf_sources ss \
             JOIN source_snapshots sn \
               ON sn.user_id = ? AND sn.source = ss.source AND sn.feed_id = ss.feed_id \
             JOIN source_matches m \
               ON m.snapshot_id = sn.id AND m.library_id = ? AND m.book_id = ? \
             JOIN snapshot_entries e \
               ON e.snapshot_id = sn.id AND e.entry_id = m.entry_id \
             WHERE ss.shelf_id = ? \
             ORDER BY ss.position, sn.id, m.entry_id \
             LIMIT 1",
        )
        .bind::<SqlText, _>(user_id)
        .bind::<SqlText, _>(library_id)
        .bind::<SqlText, _>(book_id)
        .bind::<SqlText, _>(shelf_id)
        .get_result::<Row>(&mut *connection)
        .optional()?;
        Ok(row.map(|row| ShelfSourceMatchRecord {
            source: row.source,
            feed_id: row.feed_id,
            feed_name: row.feed_name,
            feed_web_url: row.feed_web_url,
            entry_title: row.entry_title,
            entry_web_url: row.entry_web_url,
        }))
    }

    pub fn snapshots_for_library(&self, library_id: &str) -> Result<Vec<SnapshotRecord>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlInteger)]
            id: i32,
            #[diesel(sql_type = SqlText)]
            user_id: String,
            #[diesel(sql_type = SqlText)]
            source: String,
            #[diesel(sql_type = SqlText)]
            feed_id: String,
            #[diesel(sql_type = diesel::sql_types::Nullable<BigInt>)]
            fetched_at: Option<i64>,
            #[diesel(sql_type = BigInt)]
            last_attempt_at: i64,
            #[diesel(sql_type = SqlText)]
            status: String,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            error_code: Option<String>,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            error_message: Option<String>,
            #[diesel(sql_type = diesel::sql_types::Nullable<SqlText>)]
            etag: Option<String>,
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT DISTINCT sn.id, sn.user_id, sn.source, sn.feed_id, \
                    sn.fetched_at, sn.last_attempt_at, sn.status, \
                    sn.error_code, sn.error_message, sn.etag \
             FROM source_snapshots sn \
             JOIN shelf_sources ss \
               ON ss.source = sn.source AND ss.feed_id = sn.feed_id \
             JOIN shelves s \
               ON s.id = ss.shelf_id AND s.user_id = sn.user_id \
             WHERE s.library_id = ? \
             ORDER BY sn.id",
        )
        .bind::<SqlText, _>(library_id)
        .load(&mut *self.connection())?;
        Ok(rows
            .into_iter()
            .map(|row| SnapshotRecord {
                id: row.id,
                user_id: row.user_id,
                source: row.source,
                feed_id: row.feed_id,
                fetched_at: row.fetched_at,
                last_attempt_at: row.last_attempt_at,
                status: row.status,
                error_code: row.error_code,
                error_message: row.error_message,
                etag: row.etag,
            })
            .collect())
    }

    pub fn library_ids_for_snapshot(&self, snapshot_id: i32) -> Result<Vec<String>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            library_id: String,
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT DISTINCT s.library_id AS library_id \
             FROM source_snapshots sn \
             JOIN shelf_sources ss \
               ON ss.source = sn.source AND ss.feed_id = sn.feed_id \
             JOIN shelves s \
               ON s.id = ss.shelf_id AND s.user_id = sn.user_id \
             WHERE sn.id = ? \
             ORDER BY s.library_id",
        )
        .bind::<SqlInteger, _>(snapshot_id)
        .load(&mut *self.connection())?;
        Ok(rows.into_iter().map(|row| row.library_id).collect())
    }

    pub fn due_feeds(&self, last_attempt_before: i64) -> Result<Vec<DueFeedRecord>> {
        #[derive(QueryableByName)]
        struct Row {
            #[diesel(sql_type = SqlText)]
            user_id: String,
            #[diesel(sql_type = SqlText)]
            source: String,
            #[diesel(sql_type = SqlText)]
            feed_id: String,
        }
        let rows: Vec<Row> = diesel::sql_query(
            "SELECT DISTINCT s.user_id, ss.source, ss.feed_id \
             FROM shelf_sources ss \
             JOIN shelves s ON s.id = ss.shelf_id \
             LEFT JOIN source_snapshots sn \
               ON sn.user_id = s.user_id \
              AND sn.source = ss.source \
              AND sn.feed_id = ss.feed_id \
             LEFT JOIN provider_credentials pc \
               ON pc.user_id = s.user_id \
              AND pc.provider = ss.source \
             WHERE sn.id IS NULL \
                OR ( \
                    sn.last_attempt_at <= ? \
                    AND NOT ( \
                        sn.status = 'stale' \
                        AND sn.error_code = 'unauthorized' \
                        AND ( \
                            pc.user_id IS NULL \
                            OR ( \
                                pc.created_at < sn.last_attempt_at \
                                AND (pc.verified_at IS NULL OR pc.verified_at < sn.last_attempt_at) \
                            ) \
                        ) \
                    ) \
                ) \
             ORDER BY s.user_id, ss.source, ss.feed_id",
        )
        .bind::<BigInt, _>(last_attempt_before)
        .load(&mut *self.connection())?;
        Ok(rows
            .into_iter()
            .map(|row| DueFeedRecord {
                user_id: row.user_id,
                source: row.source,
                feed_id: row.feed_id,
            })
            .collect())
    }

    /// Sets a credential's saved/verified timestamps. Tests use it to model a
    /// key replaced after a snapshot failed.
    #[cfg(test)]
    fn set_provider_credential_times(
        &self,
        user_id: &str,
        provider: &str,
        created_at: i64,
        verified_at: Option<i64>,
    ) -> Result<()> {
        diesel::update(
            super::schema::provider_credentials::table
                .filter(super::schema::provider_credentials::user_id.eq(user_id))
                .filter(super::schema::provider_credentials::provider.eq(provider)),
        )
        .set((
            super::schema::provider_credentials::created_at.eq(created_at),
            super::schema::provider_credentials::verified_at.eq(verified_at),
        ))
        .execute(&mut *self.connection())?;
        Ok(())
    }

    /// Records a manual refresh attempt and returns `Some(retry_after_secs)`
    /// when the user's cap for this source is already used up.
    pub fn claim_manual_refresh(
        &self,
        user_id: &str,
        source: &str,
        now: i64,
        limit: usize,
        window_seconds: i64,
    ) -> Result<Option<i64>> {
        let cutoff = now.saturating_sub(window_seconds);
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            diesel::delete(
                source_manual_refreshes::table
                    .filter(source_manual_refreshes::user_id.eq(user_id))
                    .filter(source_manual_refreshes::source.eq(source))
                    .filter(source_manual_refreshes::attempted_at.le(cutoff)),
            )
            .execute(connection)?;
            let attempts: Vec<i64> = source_manual_refreshes::table
                .filter(source_manual_refreshes::user_id.eq(user_id))
                .filter(source_manual_refreshes::source.eq(source))
                .order(source_manual_refreshes::attempted_at)
                .select(source_manual_refreshes::attempted_at)
                .load(connection)?;
            if attempts.len() >= limit {
                let earliest = attempts.first().copied().unwrap_or(now);
                let retry_after = (earliest + window_seconds - now).max(1);
                return Ok(Some(retry_after));
            }
            diesel::insert_into(source_manual_refreshes::table)
                .values((
                    source_manual_refreshes::user_id.eq(user_id),
                    source_manual_refreshes::source.eq(source),
                    source_manual_refreshes::attempted_at.eq(now),
                ))
                .execute(connection)?;
            Ok(None)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_support::{store, LIBRARY_ID};
    use super::*;
    use crate::contracts::{NewShelf, SnapshotStatus};
    use crate::shelves::ShelfService;
    use crate::store::CitadelStore;

    fn fixture() -> (tempfile::TempDir, CitadelStore, String, String) {
        let (directory, store, _library) = store();
        let vault = crate::vault::Vault::from_key([3; 32]);
        let alice = store.create_user("alice", "alice-password").unwrap();
        store
            .save_provider_credential(&vault, &alice.id, "hardcover", "token", None)
            .unwrap();
        let shelf = ShelfService::new(&store)
            .create_shelf(
                &alice.id,
                LIBRARY_ID,
                NewShelf {
                    name: "Reading".into(),
                    ..NewShelf::default()
                },
            )
            .unwrap();
        store
            .add_shelf_source(
                &alice.id,
                &shelf.id,
                NewShelfSourceRecord {
                    id: "source-1".into(),
                    source: "hardcover".into(),
                    feed_id: "status:1".into(),
                    feed_kind: r#"{"readingStatus":"wantToRead"}"#.into(),
                    feed_name: "Want to read".into(),
                    feed_web_url: None,
                },
            )
            .unwrap();
        (directory, store, alice.id, shelf.id)
    }

    #[test]
    fn due_feeds_skips_stale_unauthorized_until_credential_is_replaced() {
        let (_directory, store, alice, _shelf) = fixture();
        store
            .set_provider_credential_times(&alice, "hardcover", 100, Some(100))
            .unwrap();
        store
            .save_snapshot_failure(
                &alice,
                "hardcover",
                "status:1",
                200,
                SnapshotStatus::Stale,
                Some("unauthorized"),
                Some("Hardcover rejected the API key."),
            )
            .unwrap();
        assert!(store.due_feeds(1_100).unwrap().is_empty());

        // Replacing the key (saved or verified after the failure) makes the
        // feed due again promptly.
        store
            .set_provider_credential_times(&alice, "hardcover", 300, Some(300))
            .unwrap();
        assert_eq!(store.due_feeds(1_100).unwrap().len(), 1);
        store
            .set_provider_credential_times(&alice, "hardcover", 100, Some(250))
            .unwrap();
        assert_eq!(store.due_feeds(1_100).unwrap().len(), 1);

        // A network failure is still retried, and a missing credential waits.
        store
            .save_snapshot_failure(
                &alice,
                "hardcover",
                "status:1",
                200,
                SnapshotStatus::Failed,
                Some("network"),
                Some("offline"),
            )
            .unwrap();
        assert_eq!(store.due_feeds(1_100).unwrap().len(), 1);
        store
            .set_provider_credential_times(&alice, "hardcover", 100, Some(100))
            .unwrap();
        store
            .save_snapshot_failure(
                &alice,
                "hardcover",
                "status:1",
                200,
                SnapshotStatus::Stale,
                Some("unauthorized"),
                Some("bad key"),
            )
            .unwrap();
        diesel::sql_query("DELETE FROM provider_credentials")
            .execute(&mut *store.connection())
            .unwrap();
        assert!(store.due_feeds(1_100).unwrap().is_empty());
    }
}
