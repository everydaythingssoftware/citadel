# Design

The principles Citadel's interface is built on, each with examples from the
app. This is not a list of features: what a screen does is in the code and
its comments. `PRODUCT.md` says who Citadel is for; `docs/adr/0014-in-place-feedback.md`
says when to ask and when to act. Tokens live in `src/styles.css` (`--ctd-*`,
light and dark via `data-theme` on `<html>`).

Examples are marked against Apple's Human Interface Guidelines: **Follows**,
**Breaks** (with the reason), or **Beyond** (the HIG is silent and Citadel
goes further). A new break is fine. It needs its reason written beside it,
here or in the code.

## 1. Mostly Mac, never a literal copy of the HIG

"Mostly Mac", or "more Mac than Mac". The HIG isn't enough on its own:
decisions need taste, and Citadel is shared across platforms. 90% Mac is
good, 110% Mac is good; 100% is an odd middle ground. Lineage: Things, Bear,
NetNewsWire, Apple Books. Anti-references: Calibre's cluttered chrome,
generic web-app SaaS.

Citadel keeps its own character everywhere: the monochrome ink palette, the
Letterboxd-style dim on finished books, hold-to-confirm, and its covers.

**Decide on seeing it.** When the guideline and the eye disagree, build both
and keep the one that looks right.

- **Breaks**: the window's glass is AppKit's popover material, not the
  sidebar material Apple's own apps use. The HIG says to choose a material
  for its meaning, never for the colour it gives. The sidebar material was
  built first and rejected on sight: it smeared the desktop into a uniform
  grey, and the popover material lets its colour read through (`apply_glass`,
  `src-tauri/src/window.rs`).
- The focus ring was tried in ink and in an accent colour, side by side. Ink
  stayed. The palette went through several candidates before "marble only".

## 2. Covers are the colour

The chrome is carved marble and charcoal ink, drawn from the app icon. Book
covers bring every other colour, and nothing in the chrome competes with
them.

- **Breaks**: `--ctd-accent` is ink (near-black in light, marble-white in
  dark) for the default button, the selection, menu highlights and the focus
  ring. The HIG has the person's system accent colour replace an app's own;
  Citadel never reads it. The chrome stays neutral so it never competes
  with the content (`PRODUCT.md`).
- **Follows**: the HIG's own advice for apps with rich content, "prefer a
  monochromatic appearance for toolbars and tab bars".
- Colour marks a state, one colour per state, never decoration: link blue
  (`--ctd-text-link`) for links in prose, red for danger, brass
  (`--ctd-brass`) for time and drop targets, green (`--ctd-success`) for a
  finished book. State is never told by colour alone: a destructive menu
  item also says so in its words.
- The one coloured exception is the file-format badge, after Finder's
  document icons. Like Finder's, it loses its colour in a background window.
- Type follows the same split. Chrome is the system font. A book's title
  may be serif (`--ctd-font-serif`): "book titles get a literary voice;
  chrome and controls stay system." The drop overlay's one line is the only
  serif in chrome.
- Shadow and motion are spent on covers and overlays (menus, sheets, the
  drawer). Lists and grids are flat, separated by `--ctd-border` hairlines.
  No gradients in chrome; the shading on a generated cover is content.
- **Breaks**: a cover you can open lifts 2px under the pointer, where macOS
  has almost no hover motion. Covers are Citadel's own. Everything else
  answers a hover with a background tint.

## 3. Apple's measurements, chosen by device

Where Apple publishes a number, use it exactly. Pick by what the device is
(a pointer or a finger), never by window width.

- **Follows**: every font size is one of Apple's text styles, by role
  (`--ctd-text-body`, `--ctd-text-title-2`, …; the table of sizes and roles
  is at the top of the type tokens in `styles.css`). Each has the HIG's
  macOS size and its iOS size, and the token switches under
  `pointer: coarse`. Line heights and weights are Apple's for the same
  styles. CSS picks a style, never a raw size, and never writes a second
  size for touch.
- The root is 87.5% of the reader's default, not 14px, so a larger browser
  text setting scales the whole interface.
- **Follows**: one height for every regular control
  (`--ctd-control-height`, 24px, an AppKit regular control), so fields,
  pop-ups and buttons share a row. Sidebar rows are a source list's: 13px
  text on 28px rows.
- **Follows**: WCAG AA, as the HIG asks. `--ctd-ink-soft` stays at 4.5:1 or
  better on `--ctd-bg`; keep it there when tuning the palette.

## 4. An app, not a page

Citadel runs in a webview and in browsers. Nothing should give that away.

- Chrome can't be selected (`user-select: none` on the root); what a person
  would copy opts back in with `.ctd-selectable`. ⌘A never selects the
  window. Links and images don't drag out as web content. The browser's
  menu (Reload, Save Image As…) appears only in text.
- **Follows** AppKit: the arrow cursor everywhere, buttons and navigation
  included, and the I-beam in text. **Follows** the HIG: a link in running
  text gets the pointing hand, which the HIG keeps for exactly that.
- **Follows**: in a background window the chrome steps down and the glass
  goes flat. The HIG notes that custom chrome has to do this work itself
  (`data-window-inactive`). Content keeps its ink.
- **Follows**: on macOS the system draws the scrollbars, so "Show scroll
  bars" is respected. Menus appear at once and fade only on dismissal, as
  NSMenu does. The window can always be dragged, and closing it leaves the
  app in the Dock.
- **Beyond**: on Windows the webview's own keys (F5 reloads, Ctrl+P prints,
  Ctrl+= zooms) are blocked, for the same reason.

## 5. Each platform's own conventions, found by capability

macOS, in the app and in a browser, gets native-leaning components. Windows,
Linux and other browsers get clean, generic versions of the same interface:
their own conventions, not the Mac's spelled with Ctrl, and not an imitation
of Fluent or GNOME.

- Keys: Redo is also Ctrl+Y, Back is Alt+←, Delete deletes, Show Details is
  also Alt+Enter. Menus show a chord only where it works, as "⌘I" or
  "Ctrl+I".
- Words: "Move to Trash" or "Move to Recycle Bin"; "Show in Finder" or
  "Show in File Explorer".
- **Follows**: the macOS app has the menu bar and no Settings gear; the HIG
  puts Settings in the app menu under ⌘, and keeps it out of the toolbar.
  The gear stays where there is no app menu.
- In a browser the browser keeps its chords. Citadel takes only the few it
  must (Undo, Find on the Books page, Show Details, Delete).
- Ask what the platform can do, not which platform it is: "we should be
  aiming to check capabilities/platform standards, not platform specifics."
  A feature that may be missing is `Option`-typed (`platform.menu`,
  `fileOpener.quickLook`, `window.startDrag`), acted on when present, never
  a `canX` flag beside a no-op. `src/lib/platform/os.ts` is the only OS
  detection.
- Prefer a token that changes per platform over a branch in a component.
  `--ctd-menu-*` gives every menu NSMenu's glass and ink highlight on macOS
  and an opaque panel with a grey highlight elsewhere. Never assume
  transparency exists: `data-vibrancy` marks the one window that has it.
- Some Mac habits are kept everywhere because they are Citadel's character
  by now: Apple's text sizes, the alert's layout, the arrow cursor, overlay
  scrollbars that never shift content.

## 6. Content holds still

Pages sit in one opaque panel. Chrome opens, closes and resizes around it
without hiding the books or moving them.

- **Breaks**: glass is the chrome and the menus, and nothing else. Liquid
  Glass would have content scroll beneath the sidebar and toolbar; here the
  content panel sits beside them and no cover passes under glass.
- **Breaks**: the details drawer lies over the right of the grid, with no
  scrim, where the HIG's inspector takes a column of its own. The grid
  doesn't reflow when it opens, and the toolbar, sidebar and covers beside
  it stay live. Its behaviour **follows** the inspector's: non-modal, on
  the trailing side, following the selection.
- The grid's column count comes from the window as if the sidebar were
  open, so a sidebar toggle slides the block instead of reflowing it. A
  resize keeps the top row's first book in place.
- A cover's hover lift moves the art inside its hit target, never the
  target, so it can't flicker under a resting pointer.
- **Follows**: search sits above the grid it filters, the HIG's inline
  search, not at the toolbar's trailing edge.
- Page headers are compact rows of controls, not hero titles.

## 7. Quiet

Confirm where the action happened, ask rarely, interrupt only for what is
out of view (ADR 0014). No badges, no system notifications, no "Are you
sure".

- Frequent actions act at once and can be undone: Mark as Finished changes
  the cover, and Edit > Undo names it. Rare, deliberate ones get one dialog.
- **Follows**: an alert is an NSAlert. Its title names the action ("Delete
  “Middlemarch”?"), one line says what is and isn't affected, and the
  buttons are verbs.
- **Breaks**: in a destructive alert Cancel is the default button and the
  destructive one is red text. The HIG says not to make Cancel the default,
  and keeps red for actions people didn't choose. Citadel's rule is that
  Return never destroys anything.
- **Follows**, by contrast: "Forget “Fiction”?" has Forget as its default,
  not in red. Nothing is deleted, and the word says so.
- **Breaks**: deleting a book asks every time, where the HIG says not to
  alert for common, undoable deletions. Undo has to be real support in the
  data layer, and it is kept for actions frequent enough to need it.
- **Beyond**: hold-to-confirm (`HoldButton`) guards an action that would
  otherwise need a dialog in the middle of a flow: Cancel All during an
  import, Revoke on a device password. It isn't a Mac pattern. It is
  Citadel's.
- An update is a quiet row in the sidebar's footer, "Citadel 1.4 is ready".
  No dialog at launch, badge or automatic restart; ignored, it installs at
  quit.
- Undo is honest or absent. Every action that changes the library either
  registers an undo or clears the history, so Undo never reaches back
  across a change it can't see. A new action picks a side.
- Nothing flashes. Work that finishes within 300ms shows only its result,
  and a loading state that does appear stays 600ms (`usePendingGrace`). A
  hint waits before it first shows, then returns at once if asked for again
  (`useShowDelay`), as a macOS tooltip does. State changes take 120–200ms;
  `prefers-reduced-motion` is honoured globally.

## 8. Words say what will happen

- The action's own name carries its scope: "Forget", "Move to Trash",
  "Delete 2 Books…", "Undo Mark as Finished".
- **Follows**: title case for menu items; "…" on anything that opens a
  dialog; "Cancel" for cancel.
- Sentence case for titles, headings, buttons and tooltips ("Create a new
  library?", "Try again"). The HIG asks only that each kind of element
  keeps one style.
- **Beyond**: no ALL CAPS anywhere, in CSS or in copy. Text is written the
  way it shows, and identifier sources get their names ("Open Library", not
  "OPENLIBRARY").
- **Beyond**: no user text in fixed-size chrome. A title, an author or a
  file name can be any length, so buttons, sheet titles, menu items and
  pills name the thing by its role ("Combine Books"), and the text itself
  goes in content, where it can wrap. Alert titles that quote a name are a
  temporary exception.
- **Breaks**: no icon-only buttons unless the meaning is truly obvious,
  where the HIG prefers symbols in a toolbar. "Add Book…" is a bordered
  text button; a shelf's Rename and Delete are a right-click menu, not
  hover icons.
- Buttons: `primary` (filled ink) only for the default, the one Return
  presses; `default` (bordered) for the rest; `danger` is red text and
  never the default.

## 9. One keyboard, with each platform's meanings

- **Follows**: the macOS menu bar is the source of truth. Each chord is
  defined once (`MENU_ACCELERATORS` in `src-tauri/src/menu/`); the page
  binds the same table where there is no menu bar
  (`src/lib/app-shortcuts.ts`); Settings › Shortcuts is built from it
  (`src/lib/shortcut-list.ts`). A key that belongs to one page lives in
  that page's keymap.
- **Follows**: menu items dim, never vanish, and their titles say what
  they'll act on ("Open 15 Books"). In a context menu the HIG is the
  reverse, and so is Citadel: what doesn't apply is absent.
- Typing wins. While a field, sheet or alert has the keyboard, the Book
  menu stands down, so ⌘⌫ deletes text, not books, and the field keeps its
  own Undo and Select All.
- **Follows**: standard chords keep their meaning (⌘, ⌘Z ⇧⌘Z ⌘A ⌘F ⌘W).
  ⌘I is Show Details, the Get Info reuse the HIG allows. ⌘[ and ⌘] are
  Back and Forward, as in Finder and Safari.
- **Breaks**: ⌃Tab and ⌃⇧Tab walk the sidebar. The HIG says to avoid
  Control and gives ⌃Tab to moving between groups of controls; these are
  the next and previous tab keys of Safari and Finder.
- The sidebar is numbered in display order, ⌘1…9. Digit chords match the
  physical key, since AZERTY's digit row types "&é" unshifted.
- **Beyond**: holding ⌘ shows each sidebar row's key, an iPad idea. The
  menu bar lists no shelves, so nothing else would show ⌘6…9.
- Selection is the same on every platform: a click selects a book and
  shows its details, ⌘-click and ⇧-click build a selection without them, a
  double-click opens the file. Finder's single click only selects.
- One press does one thing. Escape closes the details; the next Escape
  clears the selection.

## Breaks nobody has explained

Each of these departs from the HIG with no reason on record. Don't treat
them as precedent: each is a decision to write down above, or a bug.

- Touch controls are 36px; the HIG's minimum target is 44pt.
- A click shows a book's details as well as selecting it (principle 9).
- Why content sits beside the glass, not beneath it (principle 6).
- An Appearance setting (Auto, Light, Dark); the HIG says to follow the
  system only.
- Context menus show key equivalents on the Mac too; the HIG keeps them to
  the menu bar.
- Sidebar rows have no icons.
- Sheets have a title bar and a close button, which a Mac sheet doesn't.
- Alerts don't show the app icon.
- Increase Contrast isn't supported, and Reduce Transparency only in menus.
- Book > Show Details never becomes Hide Details.
- Citadel Help opens the README, which was cut from Windows for promising
  help docs that don't exist.
