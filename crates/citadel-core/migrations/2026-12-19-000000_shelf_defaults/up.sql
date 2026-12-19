-- Marks that a reader's default shelf for a library has been settled: either
-- the default Unread shelf was created or legacy shelves were imported, so
-- deleting every shelf later does not bring the default back.
CREATE TABLE shelf_defaults (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (user_id, library_id)
);
