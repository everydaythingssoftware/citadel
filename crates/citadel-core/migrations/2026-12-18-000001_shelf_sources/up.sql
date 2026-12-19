-- Linked shelf sources, their per-reader feed snapshots, identifier rows and
-- cached matches (ADR 0023, ADR 0024).
CREATE TABLE shelf_sources (
    id TEXT PRIMARY KEY NOT NULL,
    shelf_id TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    feed_id TEXT NOT NULL,
    feed_kind TEXT NOT NULL,
    feed_name TEXT NOT NULL,
    feed_web_url TEXT,
    position INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (shelf_id, source, feed_id)
);
CREATE INDEX shelf_sources_shelf_position
    ON shelf_sources(shelf_id, position);
CREATE INDEX shelf_sources_source_feed
    ON shelf_sources(source, feed_id);

-- One snapshot per reader, source and feed, shared by every shelf using it.
CREATE TABLE source_snapshots (
    id INTEGER PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    feed_id TEXT NOT NULL,
    fetched_at BIGINT,
    last_attempt_at BIGINT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ok', 'stale', 'failed')),
    error_code TEXT,
    error_message TEXT,
    etag TEXT,
    UNIQUE (user_id, source, feed_id)
);
CREATE INDEX source_snapshots_user_source_feed
    ON source_snapshots(user_id, source, feed_id);

CREATE TABLE snapshot_entries (
    snapshot_id INTEGER NOT NULL REFERENCES source_snapshots(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL,
    title TEXT NOT NULL,
    authors_json TEXT NOT NULL,
    added_at TEXT,
    position INTEGER,
    web_url TEXT,
    PRIMARY KEY (snapshot_id, entry_id)
);

-- Every identifier every edition of an entry carries, deduplicated per entry.
CREATE TABLE snapshot_identifiers (
    snapshot_id INTEGER NOT NULL,
    entry_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, entry_id, kind, value),
    FOREIGN KEY (snapshot_id, entry_id)
        REFERENCES snapshot_entries(snapshot_id, entry_id) ON DELETE CASCADE
);
CREATE INDEX snapshot_identifiers_kind_value
    ON snapshot_identifiers(kind, value);
CREATE INDEX snapshot_identifiers_snapshot_kind
    ON snapshot_identifiers(snapshot_id, kind, value);

-- Cached matches are per (snapshot, library): shelves of one reader using the
-- same feed in the same library share them.
CREATE TABLE source_matches (
    snapshot_id INTEGER NOT NULL REFERENCES source_snapshots(id) ON DELETE CASCADE,
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL,
    book_id TEXT NOT NULL,
    matched_at BIGINT NOT NULL,
    PRIMARY KEY (snapshot_id, library_id, entry_id, book_id),
    FOREIGN KEY (snapshot_id, entry_id)
        REFERENCES snapshot_entries(snapshot_id, entry_id) ON DELETE CASCADE
);
CREATE INDEX source_matches_snapshot_library
    ON source_matches(snapshot_id, library_id);

-- The library identifier hash a snapshot's cached matches were built from, so
-- a library change can re-match and an unchanged library is left alone.
CREATE TABLE source_match_states (
    snapshot_id INTEGER NOT NULL REFERENCES source_snapshots(id) ON DELETE CASCADE,
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    library_hash TEXT NOT NULL,
    matched_at BIGINT NOT NULL,
    PRIMARY KEY (snapshot_id, library_id)
);

-- Manual Refresh button attempts, for the per-user per-source cap.
CREATE TABLE source_manual_refreshes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    attempted_at BIGINT NOT NULL
);
CREATE INDEX source_manual_refreshes_user_source_time
    ON source_manual_refreshes(user_id, source, attempted_at);
