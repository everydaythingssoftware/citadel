# 24. Shelves in citadel.db, and linked shelves

Status: Proposed - 2026-12-18

Related ADRs: [0009](0009-citadel-users-and-sessions.md) (users and sessions), [0015](0015-view-only-library-grants.md) (view-only grants), [0021](0021-pages-for-subjects-and-shelves.md) (shelf pages), [0022](0022-book-filters-and-groups.md) (filters and shelf rules), [0023](0023-sources-and-capabilities.md) (sources).

This ADR amends ADR 0022: section 1 on where shelf rules are stored, and section 2 on evaluation precedence.

## Context

Shelves are device state today.
The desktop keeps them in `settings.json`; the web app keeps them in one browser's `localStorage`.
The server has no shelves, so a reader's shelves don't follow them from one browser to another.
A linked shelf also needs a place to keep its copy of a Hardcover feed, which can hold hundreds of books.

A spike found that about 40 files read or write shelves, but the book query needs no new meaning for manual shelves.
`LibraryBookQuery` already carries `rules`, `include_book_ids`, `exclude_book_ids` and `only_included`.

## Decision

### Shelves live in citadel.db, per reader and per library

A `shelves` table holds each shelf: its id, reader, library, name, sidebar position, rules, saved search text, sort order and whether read books are hidden.
Names are unique per reader and library, ignoring case.
A `shelf_books` table holds Always include and Exclude, one row per shelf and book, so a book can't be in both.
Deleting a reader or forgetting a library deletes their shelves.

Rules are stored as JSON in the `FilterExpression` shape the book query already accepts, and validated on write.
Rules are edited and saved whole, and nothing in `citadel.db` queries inside them.
The frontend gains the converter from `FilterExpression` back to `ShelfRules` that it lacks today.

### Shelves have their own service

Shelf operations live in `citadel_core::shelves`, not on `LibraryService`.
Every lookup and write is scoped to the signed-in reader; another reader's shelf behaves as not found.
A shelf change never changes the Calibre library, so a reader with a view-only grant may create, edit, reorder and delete their own shelves.
The server's library write checks do not apply to shelves.
The desktop reaches the service through `clb_query_shelves` and `clb_cmd_*_shelf` commands, and the web app through `/api/v0/shelves`.
The frontend's `Shelves` service owns both, per ADR 0008.

### Existing shelves

On the desktop, shelves import once from `settings.json` after libraries are imported, keeping their ids so `/shelves/<id>` links still work.
`settings.json` is cleared only after the import succeeds, and running it twice does not duplicate shelves.
A shelf for a library that isn't registered is skipped and reported, never attached to another library.
A shelf that belonged to every library is copied into each one.

On the web, shelves kept in the browser are dropped.
Browser storage belongs to a browser, not to a reader, and the same browser can sign in as different readers.

### Sources are a third way onto a shelf

In Edit Shelf, the Filter menu gains `Add source…`.
The reader picks one of their connections, then one of its feeds (ADR 0023).
A shelf can have several sources, added or removed at any time.

Citadel keeps a snapshot of each feed in `citadel.db` and matches its entries to the shelf's library.
Matching happens when the feed refreshes and when the library changes, never when the shelf opens.
A shelf with sources opens offline and fast, and keeps its last books when a key stops working, across restarts.

ADR 0022's precedence gains a step between hand-picked and excluded books:

1. Empty group.
2. Manual shelf (`onlyIncluded`).
3. Hand-picked books (`includeBookIds`), unioned into the shelf.
4. **Source books, unioned into the shelf like hand-picked books.**
5. Excluded books (`excludeBookIds`), subtracted from everything above.
6. View filters.
7. Filter value counts.

A shelf with only sources behaves like a manual shelf: it shows its source books and nothing else.
A shelf with sources and rules shows both, so Hardcover's Want to read can sit beside `Tag is Unread`.
Exclude and Always include stay local, above the source, and nothing is written back to it.

### What the reader sees

A source shows as a chip in Edit Shelf: the source's icon and the feed's name, with no counts.
Clicking it opens a popover with a link to the feed on the source, when it last refreshed, a Refresh button, the books in the feed that aren't in this library, and Remove source.
When a refresh fails or the key stops working, the popover says so and asks for the key again; the shelf keeps its last books.
The book drawer says which source put a book on a shelf, with a link to it there.

## Consequences

Shelves follow a reader between browsers, and the server can hold sources.
View-only readers can keep shelves, which they couldn't on the web before in any durable way.
Undo and the edit draft can no longer assume a shelf write finishes at once: the shelf store updates from each write's answer before Undo shows.
A shelf link opened directly waits for shelves to load before it decides the shelf is missing.
Two desktop windows need a shelf change event or a refetch on focus, since shelves no longer ride on settings' change event.
Web readers lose shelves they kept only in their browser.
Shared library shelves, and title or author suggestions to confirm, are left for later.
