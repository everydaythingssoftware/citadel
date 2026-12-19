-- Per-user, per-library shelves (ADR 0024). id is a UUID chosen by the client
-- for imports (to keep legacy ids) or by the store for new shelves; it is
-- globally unique so /shelves/<id> is stable.
CREATE TABLE shelves (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    position INTEGER NOT NULL,
    rules_json TEXT NOT NULL,
    query TEXT NOT NULL DEFAULT '',
    sort_order TEXT NOT NULL DEFAULT 'authorAz',
    hide_read BOOLEAN NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    UNIQUE (user_id, library_id, name)
);
CREATE INDEX shelves_user_library_position
    ON shelves(user_id, library_id, position);

-- Manual overrides only: books always included and books excluded.
-- One row per shelf/book prevents a book being in both lists.
CREATE TABLE shelf_books (
    shelf_id TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
    book_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('include', 'exclude')),
    PRIMARY KEY (shelf_id, book_id)
);
CREATE INDEX shelf_books_book_id ON shelf_books(book_id);
