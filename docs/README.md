# Citadel docs

Citadel is a Tauri app that uses React for the UI and Rust for the backend.

Tauri uses native WebViews to render the UI, which is why the app is so small.
It also means that not all users will see the same UI, as it depends on the
browser engine installed on the user's system.

## 📚 Architecture Documentation

- **[Frontend service boundaries](adr/0008-frontend-service-boundaries.md)** - Library, LibraryCatalog, Metadata, Platform and adapter-only runtime imports
- **[A page for each subject and shelf](adr/0021-pages-for-subjects-and-shelves.md)** - Book pages: the place from the path, custom filters in the search params, shelves opened by URL
- **[Book filters, filter groups, and shelf rules vs. view filters](adr/0022-book-filters-and-groups.md)** - Grouped filter expressions, Shelf rules vs. View filters isolation, clean URLs, and drag-and-drop
- **[Shared Rust operations and HTTP contracts](adr/0007-shared-library-contract.md)** - Core/desktop/server boundaries and generated bindings
- **[Citadel users and sessions](adr/0009-citadel-users-and-sessions.md)** - Server accounts database, browser sessions and library grants
- **[OPDS device keys](adr/0013-opds-device-keys.md)** - Per-device OPDS keys: generated, hashed, shown once, rotated and revoked
- **[View-only library grants](adr/0015-view-only-library-grants.md)** - Per-grant edit permission, enforced with the read-only check and surfaced as `canEdit`
- **[Server administrators and web setup](adr/0012-server-administrators-and-web-setup.md)** - Roles, the printed setup code, the served library in citadel.db and the setup routes

`ai-docs/` is point-in-time AI-generated analysis; it may not reflect the current code.

- **[Architecture Recommendations](../ai-docs/ARCHITECTURE_RECOMMENDATIONS.md)** - Detailed recommendations for Svelte-inspired React + Tauri/remote architecture
- **[Migration Example](../ai-docs/MIGRATION_EXAMPLE.md)** - Step-by-step guide for migrating the books feature to the new architecture
- **[Patterns Quick Reference](../ai-docs/PATTERNS_QUICK_REFERENCE.md)** - Cheat sheet of common patterns and best practices

## 🚀 Release & updater docs

- **[Updater and release operations](./updater-and-releases.md)** - Tauri updater setup, GitHub release flow, and verification checklist

**Start here if you're:**
- 🚀 **New to the project**: Read the Overview below, then [Architecture Recommendations](../ai-docs/ARCHITECTURE_RECOMMENDATIONS.md)
- 🔧 **Adding a feature**: Check [Patterns Quick Reference](../ai-docs/PATTERNS_QUICK_REFERENCE.md)
- 🏗️ **Planning refactoring**: Review [Architecture Summary](../ai-docs/ARCHITECTURE_SUMMARY.md) and [Migration Example](../ai-docs/MIGRATION_EXAMPLE.md)

## Overview

Citadel ships a bundled desktop app and a headless OPDS server. The server also
has an optional read-only library HTTP API; the complete browser client is future work.

<figure>
  <img src="./assets/images/arch-overview.png" alt="Diagram showing that the UI has a Calibre client that uses IPC to talk to the backend's calibre adapter, which calls out to libcalibre. Space is left open to demonstrate that other clients and adapters are possible." />
  <figcaption>Overview of how the UI talks to <code>libcalibre</code>.</figcaption>
</figure>

The bundled app has a React frontend that uses interprocess communication (IPC) to send async commands to the backend.
The frontend has a `Library` that can be initialized to use different kind of library types.
For now, the only option is either local or remote Calibre libraries.

All reading, creating, and updating is done by the `libcalibre` crate.
Citadel is essentially a UI wrapper around that library.

## Principles

As little business logic is written in the front end as possible, excluding UI logic.

Where possible, we look to composability and modularity.
All logic related to Calibre, for instance, is in a `libcalibre` crate that can be used in other projects.

Modules are deep, and errors are defined out of existence. For more, see
[A Philosophy of Software Design](https://openlibrary.org/books/OL28736729M/A_Philosophy_of_Software_Design).

## Patterns

### Frontend

- Stores are a thin layer over the Tauri/remote backends; components subscribe
  to stores instead of calling commands directly.
- Book browsing is paged: the library store keeps a query cache
  (`src/lib/book-page-cache.ts`) with one entry per filter/sort combination —
  the total match count plus sparse 100-book pages fetched on demand and
  invalidated (by generation stamp) after mutations. Authors and the tag
  vocabulary are still loaded as full lists.

## OPDS sharing

- [Desktop sharing and reader setup](opds-sharing.md)
- [Headless server and validation fixture](headless-server.md)
