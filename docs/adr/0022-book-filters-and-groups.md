# 22. Book filters, filter groups, and shelf rules vs. view filters

Status: Accepted - 2026-12-14.

Related ADRs: [0001](0001-grid-responsiveness-at-library-scale.md) (grid responsiveness), [0007](0007-shared-library-contract.md) (shared library contract), [0008](0008-frontend-service-boundaries.md) (frontend service boundaries), [0014](0014-in-place-feedback.md) (in-place feedback & Undo), [0019](0019-unicode-sort-order.md) (Unicode sort order), [0020](0020-unicode-case-folding.md) (Unicode case folding).

## Context

Book filtering in Citadel spans All Books, place pages (`/authors/:id`, `/series/:id`, `/tags/:id`, `/publishers/:id`), smart shelves, manual/empty shelves, and mobile filter sheets—plus nested `and`/`or` filter groups, hand-picked and excluded books, drag-and-drop, and URL sharing.

Without a single written contract, browsing a shelf blurred into editing it: dragging a book onto `Exclude…` outside `Edit Shelf` silently mutated the saved shelf, while adding a `Tag` filter created a temporary browsing filter. This ADR defines the domain model, feature rules, and user-facing invariants for book filters and shelves.

## Decision

### 1. Shelf rules vs. View filters

When viewing a saved shelf, filters exist in two distinct, never-mixed scopes:

#### Shelf rules (the saved shelf definition)
- Persisted in `settings.json` (schema v5: flat fields, optional `rules: ShelfRules`, `includeBookIds`, `excludeBookIds`, `onlyIncluded`) and loaded from the shelf's definition by its `/shelves/$shelfId` page. A shelf's identity lives in the URL path, never in the query string; its rules never live in the URL.
- **Never mutated accidentally while browsing.** Shelf rules change only through deliberate actions:
  1. **Edit Shelf mode** (`… › Edit Shelf`): shows **only** the Shelf rules (`Series`, `Tag`, `Always include`/`Include`, `Exclude`, `Revert`, `Done`, and `Save` once something has been edited, whose chevron offers `Save as New Shelf…`). Changes stay in a live edit draft in memory/store (`useShelfSession`), so editing Shelf rules never overwrites the View-filter URL; `Revert` resets the draft and restores both rules and hand-picked/excluded members in place while staying in Edit Shelf, once edited `Save` saves the draft and leaves edit mode, and `Done` leaves edit mode when nothing changed.
  2. **Update shelf** (from View filters): explicitly folds the active View filters, search, and temporary exclusions into the Shelf rules in one undoable step.
  3. **Explicit shelf-membership actions:** `Add to shelf`, `Remove from shelf`, or dropping books onto a shelf's sidebar row (all deliberate, each with `⌘Z` Undo per ADR 0014).
- In `Edit Shelf` mode, `Clear` and `Update shelf` are not shown (only `Revert` and `Done`), and the `"N more books are hidden by filters"` footer is not shown because the Shelf rules define the shelf's baseline.

#### View filters (temporary browsing filters laid over a shelf)
- The shelf page's **route filters** live in the URL query string on `/shelves/$shelfId` (e.g. `/shelves/<id>?tags=168`), cleanly separated from Shelf rules; with no View filters the URL is cleanly `/shelves/<id>` with no query string. View-only fields (`filters.view`: languages, formats, status, sequence), temporary `Find…` text (`query`), and temporary excluded books (`excludedBookIds`) live in memory in `useShelfSession` (`src/stores/library-view/shelf-session.ts`), keyed by `layerShelfId`. None of them are written to `settings.json`; they are discarded on `Clear`, switching shelves, or quitting, while URL route filters survive reload and Back/Forward.
- Hold:
  - temporary flat route filters (`filters.route`: authors, series, tags, publishers, excluded values, `anyOf`, `empty`, `notEmpty`),
  - temporary filter groups (`rules?: ShelfRules`, in the URL `rules` param),
  - view-only fields (`filters.view`),
  - temporary `Find…` text (`query: string`),
  - temporary excluded books (`excludedBookIds?: readonly string[]`).
- **Consistent browsing behavior:** Adding a `Tag` chip, creating a filter group, typing in `Find…`, or dragging books onto `Exclude…` while browsing a shelf (outside `Edit Shelf`) all write to **View filters**—never Shelf rules. Route filters update the `/shelves/$shelfId` query string immediately.
- **Never show both scopes at once (Linear pattern):**
  - While browsing a shelf, the chip bar shows **only View filters** (including `Exclude N books ×` if books were temporarily excluded).
  - Entering `… › Edit Shelf` **pauses and hides** View filters (without discarding them) so you see only Shelf rules; clicking `Done` returns to browsing and **restores** your View filters intact (including the URL query string). `Revert` resets the draft in place and stays in Edit Shelf.
- Whenever any View filter is active (`layerActive(layer)`):
  - The toolbar shows `Clear` and `Update shelf ⌄` (with `Save as new shelf…` in its menu).
  - The grid footer shows `"N more books are hidden by filters. Clear filters"` compared against the shelf's baseline total.
  - Clicking **`Update shelf`** folds View filters (rules, search, and `excludedBookIds`) into the Shelf rules atomically and clears View filters, navigating to the clean `/shelves/<id>` URL, with one `⌘Z` Undo entry that restores both the previous Shelf rules and the previous View filters (including the query string).
  - Clicking **`Save as new shelf…`** saves everything currently in view (Shelf rules + View filters + shelf members + temporary exclusions) as a new shelf.
  - Clicking **`Clear`** (or `Clear filters`) clears all View filters, including `Find…` and `excludedBookIds`, and navigates to `/shelves/<id>` with empty search params.

#### Off a shelf (All Books & Place pages)
- Only one scope exists (no saved shelf underneath).
- Flat route filters (`authors`, `series`, `tags`, `publishers`, `not*`, `anyOf`, `empty`, `notEmpty`) and non-flat `rules` live in the URL; view-only filters (`formats`, `languages`, `status`, `sequence`), `query`, and temporary `leftOutBooks` live in `useLibraryView` (in memory, cleared on changing place or quitting).
- `Save…` saves the current view as a new shelf.

---

### 2. Filter expression model & evaluation precedence

Every filter set is a `FilterExpression` (`match: "all" | "any"`, `items: Array<FilterCondition | FilterGroup>`, `MAX_GROUP_DEPTH = 1`), mirrored in Rust (`citadel_core::BookQuery::rules`, per ADR 0007) and persisted as `ShelfRules`.

Evaluation obeys this exact precedence order:
1. **Empty group:** `items: []` is a no-op (matches all books) until a condition is added.
2. **Manual / empty shelf (`onlyIncluded`):** A shelf with no filter rules and no find text sets `onlyIncluded: true` and matches only `includeBookIds` (0 books when empty). Adding any filter rule turns `onlyIncluded` off.
3. **Shelf hand-picked books (`includeBookIds`):** Unioned into the shelf regardless of Shelf rules.
4. **Shelf excluded books (`excludeBookIds`):** Subtracted from the shelf, overriding both Shelf rules and `includeBookIds`.
5. **View filters (`narrow` + View `excludedBookIds`):** Applied on top of the entire shelf result, **hand-picked books included**—a book stays visible only if it matches the View filters and is not in View `excludedBookIds`.
6. **Filter value counts:** `listFilterValues` is scoped to the active query so offered values and counts reflect the visible set (with Unicode sort order and case folding per ADRs 0019 & 0020).

---

### 3. Clean URL contract

- TanStack Router uses custom `stringifySearchParams` / `parseSearchParams` (`src/lib/navigation/search-params.ts`).
- **Clean URLs only:** Flat array params serialize as comma-separated values without JSON brackets or quotes:
  ```
  ?series=13,12,2,9,5,10&tags=6,1&publishers=66,96,12&anyOf=series,tags,publishers
  ```
- Only non-flat filter-group `rules` use compact JSON in the `rules` param. Empty arrays, `null`, `undefined`, and empty strings are omitted.
- **Shelf URLs:** A shelf's identity lives in its path, `/shelves/$shelfId`; its Shelf rules load from the shelf definition in `settings.json` and are never serialized into the URL. Only View filters appear in the query string on `/shelves/$shelfId?...` (route filters such as `/shelves/<id>?tags=168`, with non-flat groups in `rules`); path resolution drives the open shelf, title, sidebar highlight, and Back/Forward. With no View filters the URL is cleanly `/shelves/<id>` with no query string; `Clear` returns there, and `Update shelf` folds View filters into the shelf and clears the query string (Undo restores both the prior shelf and prior View filters).

---

### 4. Filter bar layout, folding & pinning

- **Dedicated second row:** On desktop, whenever any filter chips or shelf book chips are rendered, they always occupy a full-width second row below `Find…`, `Filter`, actions, and `Sort`/`View`.
- **Fold mode:** Chips stay on one line; overflowing chips collapse into an `N more` popover.
- **Ordering & pinning:** Newly added flat chips prepend so the chip just added is always in view. An active group being edited (`menuGroup`) and any active book drop target (`data-shelf-drop`) are pinned and never fold away.
- **No phantom slots:** Hidden/empty `ShelfBookChip` elements are never mounted in `ChipBar`, so `N more` counts only rendered chips and never renders empty rows.
- **Phone:** Chips live inside the Filter sheet; groups render as inset outlined cards.

---

### 5. Filter groups UI (Design B)

- **Invisible until used:** `Add filter group` is the last item in the Filter menu behind a divider, with no subtitle.
- **Outlined tray:** A group is a concentric outlined tray (`18px` radius) with clickable `or`/`and` words and a pinned, optically centered `•••` menu (`Add filter`, `Match all`/`Match any`, `Ungroup`, `Remove group`) that never wraps onto its own line.
- **Empty group pill:** Renders as a `30px` dashed pill (`+ Add filter`, `•••`) matching the `Filter` button's height.
- **Top-level connectors:** Omitted when top-level `match === "all"`; `or` connectors appear when top-level `match === "any"`.
- **Add filter to group:** Anchors the Filter menu popover directly to the group tray.
- **Ungroup & cleanup:** `Ungroup` flattens every condition to the top level without losing filters; removing or dragging out the last condition removes the empty group automatically.

---

### 6. Drag-and-drop

#### Filter chips (pointer-based)
Uses pointer events (`src/lib/chip-pointer-drag.ts`) because Tauri's `dragDropEnabled` intercepts HTML5 drags on macOS:
- Drop chip onto top-level chip → bracket into a new `or` group.
- Drop chip onto group tray → join that group.
- Drop grouped chip outside its group → move to top level (removing the source group if empty).

#### Books onto shelves & chips
- Uses `tauri-plugin-drag` on desktop with up to 3 fanned covers, real bundled placeholder paintings for coverless books, and a single count badge.
- **Race-safe drop handling:** `startDrag` waits 80 ms before clearing `dragging`, and `useShelfDrop` preserves `lastTarget` briefly across `setBooksDragging(false)` (cleared immediately if the pointer moves off the target or leaves the window) so `drop` still lands if `startDrag`'s end callback arrives before WKWebView's `onDragDropEvent("drop")`.
- **Drop targets & visual feedback:**
  - **Shelf sidebar row:** Highlights in accent color (`data-drop-target`) on hover; dropping adds books to that shelf's Shelf rules (`includeBookIds`, un-excluding if excluded), confirms with the sidebar's `+N`/`−N` bubble, with `⌘Z` Undo.
  - **Edit Shelf mode:** `Always include…` / `Include…` and `Exclude…` chips highlight in brass (`data-over`) on hover and edit Shelf rules directly (only shown when a drop would change the shelf).
  - **Browsing a shelf (outside Edit Shelf):** `Exclude…` highlights in brass (`data-over`) on hover and adds books to **View filters** (`excludedBookIds`), with `Clear`, `Update shelf`, and `⌘Z` Undo.
  - **Filtered non-shelf page:** `Exclude…` adds to temporary `leftOutBooks` (with `⌘Z` Undo). Unfiltered All Books shows no chip.

---

### 7. Value picker, labels & shelf copy

- **Operator on the chip:** `ValuePicker` has no `Match [ Any of | All of ]` footer; combining verbs (`is`, `is any of`, `is all of`, `is not`, `is none of`) are edited directly on the chip.
- **Shift-click range selection:** In multi-select list pickers, Shift-clicking toggles the contiguous range from the last clicked row in one atomic `pickMany` update.
- **Instant label resolution:** Names returned by `listFilterValues` are cached in `rememberFilterValues` (keyed by stringified ID) as a fallback in `buildFilterCatalog`, so chips never flash `"Tag"` before store lists load. Loaded store lists always take precedence.
- **Creating shelves:** Sidebar `+` saves the current view (creating an empty manual shelf when All Books is unfiltered); `File › New Shelf…` always creates an empty manual shelf.
- **Shelf book chip copy (Option 2):**
  - Shelf with rules: `Always include <N books>` and `Exclude <N books>`.
  - Manual shelf (no rules): `Include <N books>` and `Exclude <N books>`.
  - Restoring an excluded book uses `Include` (`Included` in-place confirmation, `Include on Shelf` in context actions).
- **Bulk bar vs details drawer:** Single-clicking a book to open its details drawer hides the floating bulk bar; Cmd/Ctrl-clicking 1 book (details closed) or selecting 2+ books shows it.

## User acceptance stories

1. **Browsing a shelf with View filters:** On `Kindle Books`, adding `Tag is Interplanetary voyages` or dragging `Ender's Game` onto `Exclude…` narrows the grid immediately, shows only View filter chips + `Clear` + `Update shelf ⌄` + `"N more books are hidden by filters"`, and leaves the saved shelf untouched until `Update shelf` is clicked.
2. **Editing Shelf rules without losing View filters:** Clicking `… › Edit Shelf` hides View filters and shows only Shelf rules (`Revert` / `Done`); clicking `Revert` resets changes in place and stays in Edit Shelf, while clicking `Done` returns to browsing with View filters still intact.
3. **Dragging books onto a shelf:** Dragging selected books onto a shelf row in the sidebar highlights the shelf row while hovering, adds the books to that shelf on drop, shows the `+N`/`−N` bubble, and supports `⌘Z` Undo.
4. **Building filter groups:** Dragging one chip onto another or clicking `Filter › Add filter group` creates an outlined `or` tray; `Shift+click` in a value picker selects/deselects a range in one step.
5. **Clean URLs:** Filtered views produce readable comma-separated URLs (`?series=13,12&tags=6,1&anyOf=series,tags`) that round-trip cleanly on reload. Shelves live at `/shelves/<id>` with View filters only in the query string; an unfiltered shelf has no query string.

## Consequences

- **Shelf rules** and **View filters** are cleanly separated and never shown simultaneously.
- All filter transitions stay pure functions under `src/lib/` behind service boundaries (ADR 0008).
- Native macOS drag-and-drop is verified end-to-end against the live desktop window with `cua-driver`.
