# Citadel Development Guide

## Commands
- **Package manager**: bun (`bun.lockb` is the only lockfile). Never install with pnpm/npm — a foreign install rewrites node_modules and corrupts Vite's optimize cache.
- **Production build**: `bun run build` (builds frontend then backend via Tauri)
- **Dev mode**: `bun run dev` (starts Tauri app with hot reload)
- **Format**: `bun format` (formats both frontend & backend). Always use this instead of `cargo fmt`, which only formats the root crate and misses workspace members like `libcalibre`.
- **Lint**: `bun lint` (lints both)
- **Test**: `cargo test` (for Rust), `vitest` or `bun test` (for frontend)
- **Run single test**: `cargo test test_name` or `vitest run path/to/test.ts`

## Architecture
- **Tauri app**: Backend in Rust (src-tauri/), frontend in React/TypeScript (src/)
- **libcalibre**: Calibre library crate (SQLite via Diesel ORM), publishable on its own (`crates/libcalibre/README.md`). Keep Citadel out of it: genres live in `citadel_core::genres`. It doesn't write `metadata.opf`; it queues changed books in `metadata_dirtied` so Calibre writes its own backups. Diesel stays out of its public API; tests reach connection helpers through the hidden `__internals` feature.
- **Main binary**: citadel-desktop, runs embedded in Tauri
- **Shared library API**: `crates/citadel-core` owns shared DTOs, errors and `LibraryService` operations. Tauri adapters in `src-tauri/src/library/{command,query}.rs` and Axum routes in `crates/citadel-server/src/api` delegate to it. See `docs/adr/0007-shared-library-contract.md`.
- **Metadata providers**: `crates/citadel-metadata` owns Open Library / Hardcover / SRU lookups, shared by the desktop and server, with per-provider rate limits and a circuit breaker. See `docs/adr/0010-metadata-lookup-on-the-server.md`.
- **Host networking**: core crates reach the operating system's network only through seams. `crates/citadel-host` implements them: `SystemHost` (interfaces, OPDS sockets) and `ReqwestHttp` (outbound HTTP, behind `citadel_core::http::HttpClient`). The server runs in-process through `citadel_server::run_in` and its `Shell`, whose `TcpApi` binds the JSON API's socket. Tests of behaviour bind no ports: use `InProcessHost` and `RouterHttp` from `citadel-host`, or call routers directly. Sockets are opened only by tests of socket-level code: `citadel-host`'s adapters, the accept loop in `crates/citadel-opds/tests/listener.rs`, and the two memory tests in `crates/citadel-server/tests/headless_process.rs`, which need the real process. `docker/smoke-test.sh` checks the real binary.
- **citadel.db**: `citadel_core::store` owns Citadel's own database (users with a `reader`/`administrator` role, sessions, hashed per-device OPDS keys per ADR 0013, library registry keyed by Calibre UUID, the served library, grants that may be view-only per ADR 0015, provider credentials sealed by `citadel_core::vault` per ADR 0011). Desktop keeps it in app data with one local user; the server in its state directory and sets itself up from the browser with a printed setup code. See `docs/adr/0009-citadel-users-and-sessions.md` and `docs/adr/0012-server-administrators-and-web-setup.md`.
- **Frontend services**: Library owns selected-library operations, LibraryCatalog owns discovery/opening, Metadata owns provider lookups, and Platform owns native capabilities. Runtime Tauri/generated-command imports are adapter-only (`bun lint:boundaries`). See `docs/adr/0008-frontend-service-boundaries.md`.
- **Tauri state**: Global state managed via CitadelState in `src-tauri/src/state.rs`
- **Platform and menu bar**: `src/lib/platform/os.ts` is the only OS detection (`usePlatform().os`; `data-platform`/`data-runtime` on `<html>`). The macOS menu bar lives in `src-tauri/src/menu/`, which defines each command's accelerator once (`MENU_ACCELERATORS`, exported to `src/bindings.ts`); its commands run through `src/lib/hooks/use-menu-commands.ts` and its state is pushed by `use-menu-bar-sync.ts`. `src/lib/app-shortcuts.ts` binds the same chords where there is no menu bar, adding only the Windows/Linux and browser rules. Platform features that may be missing are `Option`-typed. See `DESIGN.md`.
- **Database**: SQLite Calibre library, Diesel schema in `crates/libcalibre/src/schema.rs`. `crates/libcalibre/src/schema_versions.rs` runs ordered per-version migrations: a new library starts at the version-26 baseline (`crates/libcalibre/src/sql/v26.sql`) and migrates through `v26_to_v27.sql`, `v27_to_v28.sql`, … exactly as an existing library upgrades. A new schema version adds one migration; migrations don't use `IF NOT EXISTS`; libraries older than its minimum are refused, and nothing upgrades on open. libcalibre's SQL is written from a behavioural spec of Calibre's schema, not from Calibre's source: don't paste Calibre's SQL or code into it.

## Code Style

### Rust

- Follow existing Rust idioms; use `Result<T, String>` for Tauri commands
- Imports: Group std, external crates, then internal modules
- Error handling: Use `thiserror` in libcalibre, map to String in Tauri layer
- Naming: snake_case functions, CamelCase types, prefix commands with `clb_cmd_` or `clb_query_`
- Types: Use specta derive for TS bindings on all Tauri command types
- No comments unless complex; keep code self-documenting

### TypeScript

- Imports: Use `type` keyword for type-only imports; group by `type` imports first, then value imports; use `@/` alias for src imports
- Types: Use `interface` for object shapes, `type` for unions/intersections; make generic names descriptive, e.g. `TDeviceType` instead of `D`
- Naming: camelCase functions/variables, PascalCase components/types, SCREAMING_SNAKE_CASE for const objects used as enums
- Components: Export as named exports (not default); use functional components with destructured props typed via interface
- Enums: Use `as const` objects instead of enums (e.g., `const AuthorSortOrder = { nameAz: "name-asc" } as const`)
- Structure: Organize as atoms/molecules/organisms for components; put hooks in `lib/hooks/`, services in `lib/services/`
- Async: Use `async`/`await`; check Tauri command results for `status === "error"` before accessing `data`
- Strict mode: `strictNullChecks` and `noUncheckedIndexedAccess` enabled; always handle undefined/null cases
- Use functional programming concepts
- Prefer Rust-style safety, utility types like Result and Option
- **Feedback**: confirm actions in place (a row changes or leaves); top-right banners only for out-of-view or background events. Frequent actions act at once with Undo; rare, deliberate ones get one dialog. Say what is and isn't affected, ideally in the action's name. See `docs/adr/0014-in-place-feedback.md`.
- **UI copy**: sentence case for titles, buttons, labels and tooltips; title case for menu items; "…" on anything that opens a dialog. No ALL CAPS, in copy or with `text-transform: uppercase`.
- **UI tokens**: font sizes and line heights come from `--ctd-text-*` / `--ctd-leading-*`, never raw `px` or `rem`. A `primary` button is only the default action, the one Return presses; `danger` is red text and never the default.
- **Functional core, imperative shell**: Prefer plain pure JS/TS functions in `src/lib/` over hooks whenever logic does not require React lifecycle/subscriptions. Every React component (aside from infrastructure providers) should serve strictly one of two roles, kept cleanly separated:
  1. **Pure visual components**: apply layout and styles, data in / callbacks out, no I/O, no store subscriptions, no business-logic hooks (at most minimal local UI state or conditional visibility based on props/environment).
  2. **Logic-wiring components**: pull in hooks, stores, services, and pure `src/lib/` functions, wire up callbacks/effects, and pass data + callbacks down to pure visual components—with minimal or no styling of their own.

## Driving the app for e2e verification (agents)

Debug builds embed `tauri-plugin-webdriver-automation` (registered debug-only in
`src-tauri/src/main.rs`). When the app runs via `bun run dev`, it prints
`[webdriver] listening on port <N>` (dynamic port, changes on every Rust
rebuild). POST JSON to `http://127.0.0.1:<N>` to drive the live app fully in
the background — no window focus, no macOS permissions:

- `/element/find` `{"using":"css","value":"..."}`, `/element/click`,
  `/element/text`, `/navigate/current`, `/screenshot` (base64 PNG),
  `/script/execute` (runs in the app's main JS world)
- Do NOT use `/element/send-keys` on React controlled inputs — it updates
  React's value tracker without firing onChange. Instead use `/script/execute`
  with the `HTMLInputElement.prototype` value-setter + dispatched `input` event.
- The installed plugin (0.1.3) reconstructs screenshots from serialized HTML
  in an SVG foreignObject. It loses element scroll offsets, so deep-scroll
  captures can look blank even when row geometry is correct. Use DOM checks
  for scrolling and a browser/native capture for visual verification. These
  captures omit vibrancy and the translucent sidebar.
- Full endpoint list: https://github.com/danielraffel/tauri-webdriver/blob/main/SPEC.md

`tauri-wd` (W3C WebDriver CLI for WebDriverIO suites) launches its own app
instance — never run it while `bun run dev` is up; two instances fight over the
settings store and library database.

Endpoint response shapes differ: `/screenshot` returns `{"data": "<base64>"}`
while `/script/execute` returns `{"value": ...}`.

## Running several worktrees at once

Linked git worktrees, `jj` workspaces, and `CITADEL_DEV_INSTANCE=<name>` runs
each get isolated ports, desktop bundle ID (`…dev.<slug>`), `citadel.db`, and
an auto-seeded v28 sample library + loose sample books (`tools/dev/worktree.ts`,
`tools/fixtures/`). `dev:server` also creates a dev admin (`admin` / `citadel-dev`).
Pass `-- --fresh` to skip seeding/admin; override defaults via uncommitted
`citadel-dev.local.json` (`autoSeed`, `fakeHardcover`, `preset`, `libraryPath`, `serverAdmin`).
Seeded worktree dev launches use a debug-only in-process fake Hardcover
(`fakeHardcover: true`, also controlled by `CITADEL_FAKE_HARDCOVER=0|1`) that
serves `@sample-reader`, the six reading statuses and two lists from the
sample library, and seeds the `dev-fake-hardcover` key in the dev vault so
Add source works on first launch; release builds compile it out.
Main checkout keeps 1420/8081/8080. Commands: `bun run dev [-- --fresh]`,
`bun run dev:server [-- --fresh --host]`, `bun run dev:web`, `bun run dev:ports`,
`bun run dev:prune [-- --dry-run]`, `bun run fixtures:library [-- --size small|large|xl]`,
`bun run fixtures:books`, `bun run fixtures:fetch` (optional Gutenberg EPUB/cover cache).

## Testing the web app against a running server

Frontend changes don't need a new server image. Point Vite's dev server at a
running `citadel-server` (a Docker container, or `target/debug/citadel-server`)
and edits hot-reload:

    CITADEL_API_URL=http://localhost:8081 bun run dev:web -- --host

`--host` serves on the LAN, so a phone can open `http://<computer>.local:1420`
(in a worktree, `bun run dev:server -- --host` and the port it prints).
The proxy keeps the browser's `Host` header (no `changeOrigin`): the server
refuses state-changing requests whose `Origin` differs from the address they
arrived at. A server with `publicUrls` set refuses other addresses, Vite's
included.

## Testing first-run / onboarding states (dev build)

The dev build's settings live at `~/Library/Application Support/
software.everydaythings.citadel.dev/settings.json` (separate bundle id from
prod). Back the file up, edit, test, restore byte-exact — and quit the app
before each edit, since the app persists settings on change:

- Fresh run: set `activeLibraryId` to `""` → boot decision runs detection.
- No-detection chooser: also rename `~/Library/Preferences/calibre/
  global.py.json` aside (restore immediately); detection falls back to
  `~/Calibre Library`, so that must not exist either.
- Broken path: add a `libraryPaths` entry pointing at a nonexistent folder and
  make it active.
- A valid throwaway library for adopt/recovery tests: create one at the
  current schema with `libcalibre::Library::create_library_at`, or build an
  older one (schema 26, which also exercises the upgrade prompt) by running
  `crates/libcalibre/tests/fixtures/calibre_schema_26.sql` against an empty
  `metadata.db` and inserting a `library_id` row.

Vite HMR keeps the first-run flow's in-memory state across frontend edits, so
a running card can be restyled and re-screenshotted without replaying the
flow. Settings changes need an app restart to be picked up.

## macOS permissions (TCC)

Reading `~/Library/Preferences/**` from the app process (e.g. Calibre's
`global.py.json` for library detection) triggers no TCC prompt and needs no
entitlement — Preferences is not a TCC-protected location for non-sandboxed
apps. Verified empirically 2026-07-10 (CDL-19): the read succeeded in a live
debug build with zero `com.apple.TCC` log events at the moment of access.
TCC-protected user folders are Desktop/Documents/Downloads and app data like
Photos or Mail. When checking, use `/usr/bin/log show --predicate 'subsystem ==
"com.apple.TCC"'` — bare `log` is a zsh builtin that silently shadows it.

## SQLite on macOS persists WAL sidecars

Citadel links Apple's system SQLite (`/usr/lib/libsqlite3.dylib`), which
enables `SQLITE_FCNTL_PERSIST_WAL` by default: `-wal`/`-shm` sidecars survive
a clean close of the last connection, for every WAL database and every
connection (verified empirically 2026-07-10, CDL-19 — even `/usr/bin/sqlite3`
leaves them). No connection-level dance (`PRAGMA query_only` off, explicit
`wal_checkpoint`, even `journal_mode=DELETE`) removes both files; a connection
that ever set `query_only=ON` additionally never checkpoints at close. Don't
write tests asserting sidecar deletion — assert the database file's bytes are
unchanged and tolerate the two sidecars. Calibre-managed libraries are
journal-mode and stay fully byte-clean under read-only access.
