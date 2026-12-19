# 23. Sources, connections and capabilities

Status: Proposed - 2026-12-18

Related ADRs: [0010](0010-metadata-lookup-on-the-server.md) (metadata lookup on the server), [0011](0011-secrets-vault.md) (secrets vault), [0024](0024-shelves-in-citadel-db-and-linked-shelves.md) (linked shelves).

## Context

Readers keep their reading life in Hardcover, Goodreads, The StoryGraph or Fable.
Citadel knows Hardcover only as a metadata lookup, one variant in the closed `MetadataProvider` enum.
Linked shelves (ADR 0024) need Hardcover for something else: the books in a reader's statuses and lists.
Each new feature or new site would otherwise mean another special case in that enum.

A spike against a real Hardcover account settled what Hardcover offers.
It has six reading statuses and any number of lists, each one cheap to fetch.
It has no usable push.
Its legacy tokens last a year and allow bursts of five requests.
Citadel stores Hardcover's numeric book id in `hardcover:` identifiers, because the id is stable while a slug can change or be reassigned.

## Decision

**A source is a site or service Citadel can get book data from.**
Hardcover is the first.
Goodreads, The StoryGraph, Fable and a CSV export are later ones.
A source declares its capabilities: `metadata.lookup`, `covers`, `shelves.feeds`, and later `progress` or `ratings`.
The UI asks which of a reader's connections can feed a shelf, rather than naming Hardcover.

**A connection is one reader's account at a source.**
Its credential is the reader's `provider_credentials` row, sealed by the vault (ADR 0011).
Connections belong to a reader, never to a library or an administrator.
On the desktop the Hardcover key moves from `settings.json` into the vault, so a refresh can run in the background without the frontend.

**A feed is a list of books a connection offers, and an entry is one book in it.**
For Hardcover, the feeds are the six reading statuses and the reader's own lists.
An entry carries a title, authors, when it was added, its position in a list, and whatever identifiers the source knows.
Hardcover entries carry the book's slug and number, the edition number, ISBN-10 and ISBN-13, ASIN, and Goodreads and Open Library ids from Hardcover's mappings.
Identifiers are deduplicated per entry, because one Hardcover book can carry dozens of Goodreads ids.

**Every source is an extract, load and transform pipeline.**
Extract gets raw data: a GraphQL call, a CSV upload, or later plugin code.
Load keeps what came back and when.
Transform turns it into feeds and entries.
Citadel owns everything after that: matching, the snapshot, the shelf and the UI.
A source never decides which library book an entry is.

**Citadel matches by identifier only.**
An entry matches a book when they share an identifier, after the matcher normalises it.
ISBN-10 and ISBN-13 compare as ISBN-13.
A Hardcover book id compares against `hardcover:`; a slug saved by an older library still matches.
An ASIN compares against `asin`, `amazon` and `mobi-asin`, the labels Calibre writes.
Open Library paths lose their `/books/` or `/works/` prefix.
Title and author never match on their own.
A wrong book silently on a shelf is worse than a missing one.

**Refresh uses push where a source offers it, and otherwise polls.**
Hardcover offers no push, so its feeds refresh every 15 minutes.
A Refresh button refreshes now, a few times per time window.
Each source keeps to its published rate limits and reads the limit headers it is sent.
For Hardcover that means one feed per request, paced, and never more than five top-level fields in a query.
A bad or expired key keeps the last snapshot and marks the source stale until the reader gives a new key.

**Nothing flows back to a source.**
Citadel reads statuses and lists and never writes them, read status included.

**Built-in sources live in the Rust core, and there is no plugin system yet.**
Hardcover implements the source contract in `citadel-metadata` and `citadel_core::sources`.
Once the contract has held up for Hardcover and a CSV import, it becomes the plugin interface.
The likely runtime is Extism Wasm, with an allowlist of hosts a plugin may reach.
Every Citadel action would then be a named method, the way Rex exposes its CLI, so a plugin calls the same methods the app does.
That is a later decision.

## Consequences

Adding a feature to Hardcover, or a new source, means declaring a capability and implementing extract and transform, not editing every screen.
The matcher is shared, so every source gets the same identifier rules.
The `MetadataProvider` enum stays for lookups; metadata lookup moves onto the source model only when another source needs it.
Polling Hardcover costs nine cheap requests every 15 minutes for a typical reader.
Matches depend on the identifiers a library holds: books with none never match, and a different edition matches only if its ISBN is among those the source sends.
