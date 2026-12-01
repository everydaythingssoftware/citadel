# Design

Citadel's ten design principles, each with examples from the app. This is
not a list of features: what a screen does is in the code and its comments.
`PRODUCT.md` says who Citadel is for; `docs/adr/0014-in-place-feedback.md`
says when to ask and when to act. Tokens live in `src/styles.css` (`--ctd-*`,
light and dark via `data-theme` on `<html>`).

## 1. More Apple than Apple

Apple's Human Interface Guidelines, for the Mac and for iOS, are the guide.
They are well thought out, and Citadel deviates in only a few places, each
listed at the end with its reason. Where the HIG is silent, Citadel goes
further in the same direction. Lineage: Things, Bear, NetNewsWire, Apple
Books.

- Where Apple publishes a number, use it exactly. Every font size is one of
  Apple's text styles, by role (`--ctd-text-body`, `--ctd-text-title-2`, …;
  the table of sizes and roles is at the top of the type tokens in
  `styles.css`). Each has the HIG's macOS size and its iOS size, and the
  token switches under `pointer: coarse`. Line heights and weights are
  Apple's too. CSS picks a style, never a raw size.
- One height for every regular control (`--ctd-control-height`, 24px, an
  AppKit regular control), so fields, pop-ups and buttons share a row.
  Sidebar rows are a source list's: 13px text on 28px rows.
- An alert is an NSAlert. Its title names the action ("Delete
  “Middlemarch”?"), one line says what is and isn't affected, and the
  buttons are verbs. "Forget “Fiction”?" has Forget as its default and not
  in red, as the HIG has it for a deliberate action that destroys nothing.
- A sheet is modal, and a click outside does nothing.
- Appearance follows the system. A setting for it appears only where
  Citadel can't detect the system's.
- Further than Apple: holding ⌘ shows each sidebar row's key, an iPad idea
  brought to the desktop. No ALL CAPS anywhere, in CSS or in copy.
- When the guideline and the eye disagree, build both and decide on seeing
  them. The focus ring was tried in ink and in an accent colour, side by
  side. The window's glass is the one place the eye overruled the HIG (see
  the deviations).

## 2. Colour mostly comes from the book covers

The chrome is marble and charcoal ink, drawn from the app icon. Colour
elsewhere is rare and always means something.

- `--ctd-accent` is ink (near-black in light, marble-white in dark) for the
  default button, the selection, menu highlights and the focus ring. This
  follows the HIG's advice for apps with rich content: "prefer a
  monochromatic appearance for toolbars and tab bars".
- The colours Citadel does have each mark one state, never decoration: link
  blue (`--ctd-text-link`) for links in prose, red for danger, brass
  (`--ctd-brass`) for time and drop targets, green (`--ctd-success`) for a
  finished book.
- The one decorative use is the file-format badge, coloured after Finder's
  document icons. Like Finder's, it fades in a background window.
- Type follows the same split. Chrome is the system font; a book's title
  may be serif (`--ctd-font-serif`).
- Shadow is spent the same way, on covers and on overlays (menus, sheets,
  the drawer). Lists and grids are flat, separated by `--ctd-border`
  hairlines. No gradients in chrome; the shading on a generated cover is
  content.

## 3. Citadel must feel like a native desktop application

It runs in a webview. Nothing should give that away.

- Chrome can't be selected (`user-select: none` on the root); what a person
  would copy opts back in with `.ctd-selectable`. ⌘A never selects the
  window. Links and images don't drag out as web content. The browser's
  menu (Reload, Save Image As…) appears only in text.
- In a background window the chrome steps down and the glass goes flat. The
  HIG notes that custom chrome has to do this work itself
  (`data-window-inactive`).
- The window can always be dragged, closing it leaves the app in the Dock,
  and menus appear at once and fade only on dismissal.
- The menu bar is the source of truth for commands. Each chord is defined
  once (`MENU_ACCELERATORS` in `src-tauri/src/menu/`), and Settings ›
  Shortcuts is built from the same table (`src/lib/shortcut-list.ts`). Menu
  items dim, never vanish, and their titles say what they'll act on ("Open
  15 Books", "Undo Mark as Finished").
- Standard chords keep their meaning (⌘, ⌘Z ⇧⌘Z ⌘A ⌘F ⌘W). ⌘I is Show
  Details, the Get Info reuse the HIG allows. ⌘[ and ⌘] are Back and
  Forward, as in Finder and Safari.
- Typing wins. While a field, sheet or alert has the keyboard, the Book
  menu stands down, so ⌘⌫ deletes text, not books, and the field keeps its
  own Undo and Select All.
- Books behave like files in Finder: ⌘-click and ⇧-click build a selection,
  a double-click opens the file in its own app, Space is Quick Look, and a
  cover dragged out of the window copies its file. The details drawer is an
  inspector: non-modal, on the trailing side, following the selection.

## 4. Built for the platform you use it on

Citadel feels like a native Windows app on Windows, a natural Mac app on
macOS, and like it was built for the browser on the web.

- **Keys.** macOS uses ⌘; Windows and Linux get their own chords, not the
  Mac's spelled with Ctrl: Redo is also Ctrl+Y, Back is Alt+←, Delete
  deletes, Show Details is also Alt+Enter. Menus show a chord only where
  it works, as "⌘I" or "Ctrl+I".
- **Words.** "Move to Trash" or "Move to Recycle Bin"; "Show in Finder" or
  "Show in File Explorer".
- **macOS** has the menu bar and no Settings gear: the HIG puts Settings in
  the app menu under ⌘, and keeps it out of the toolbar. The system draws
  the scrollbars, so "Show scroll bars" is respected. The window is glass.
- **Windows and Linux** keep their own window frame and controls, show the
  gear, and bind the menu bar's chords in the page
  (`src/lib/app-shortcuts.ts`). The webview's own keys (F5 reloads, Ctrl+P
  prints, Ctrl+= zooms) are blocked.
- **The browser** keeps its chords; Citadel takes only the few it must
  (Undo, Find on the Books page, Show Details, Delete). A double-click
  downloads the book, since a page can't open it. The root font size is
  87.5% of the reader's default, not 14px, so the browser's text setting
  scales everything.
- **Touch** gets Apple's iOS text sizes and taller controls from the same
  tokens, and the details drawer becomes a full-screen sheet that swipes
  closed.

## 5. A focused, minimal, restrained UI

The app recedes. Few controls, plain words, nothing that moves or asks
without need.

- Ask rarely, confirm in place (ADR 0014). No "Are you sure". A banner is
  only for what is out of view.
- An update is a quiet row in the sidebar's footer, "Citadel 1.4 is ready".
  No dialog at launch, badge, notification or automatic restart; ignored,
  it installs at quit.
- Content holds still. Pages sit in one opaque panel, and chrome moves
  around it. A sidebar toggle slides the grid instead of reflowing it, and
  scrollbars overlay and never shift content.
- Nothing flashes. Work that finishes within 300ms shows only its result,
  and a loading state that does appear stays 600ms (`usePendingGrace`). A
  hint waits before it first shows, then returns at once if asked for again
  (`useShowDelay`). State changes take 120–200ms.
- One press does one thing. Escape closes the details; the next Escape
  clears the selection.
- Few controls. Calibre's "twelve buttons where one menu would do" is the
  anti-reference. Page headers are compact rows of controls, not hero
  titles. Search sits above the grid it filters, the HIG's inline search.
- Buttons: `primary` (filled ink) only for the default, the one Return
  presses; `default` (bordered) for the rest; `danger` is red text and
  never the default.
- Plain words. The action's own name carries its scope: "Forget", "Move to
  Trash", "Delete 2 Books…". Sentence case for titles, headings, buttons
  and tooltips; title case for menu items; "…" on anything that opens a
  dialog.
- No user text in fixed-size chrome. A title, an author or a file name can
  be any length, so buttons, sheet titles, menu items and pills name the
  thing by its role ("Combine Books"), and the text itself goes in content,
  where it can wrap. Alert titles that quote a name are a temporary
  exception.

## 6. Every icon with a label

An icon never stands alone for an action. The words do the work, and the
icon, if there is one, sits beside them.

- "Add Book…" is a bordered text button in the toolbar. "Save as shelf…"
  is words too, and folds to its bookmark only when the bar runs out of
  room.
- A shelf's Rename and Delete are a right-click menu, not a pair of icons
  on the row.
- The exception is the sidebar toggle, which Apple's own apps show as a
  bare icon.
- It doesn't run the other way: not every label needs an icon. Sidebar rows
  and menu items have none.

## 7. Accessible. Period.

Not a feature to trade against the look. If a design can't be made
accessible, it is the wrong design.

- WCAG AA, as the HIG asks: `--ctd-ink-soft` stays at 4.5:1 or better on
  `--ctd-bg`; keep it there when tuning the palette. Background-window
  chrome steps down but stays at 3:1.
- State is never told by colour alone: a destructive menu item also says so
  in its words.
- The core flows work from the keyboard: the grid, the sidebar (⌘1…9,
  ⌃Tab), panel edges (arrow keys, Home and End) and the menu's commands.
- System settings are honoured: `prefers-reduced-motion` globally, the
  browser's text size through the root, and the Mac's "Show scroll bars".
- Touch targets are the HIG's 44pt.
- A control folded to an icon for lack of room keeps its tooltip and its
  accessible name.

## 8. Citadel accepts complexity to make the experience better

When the simple implementation would feel slightly wrong, Citadel takes the
complicated one. The cost is paid in the code, never by the person using
it.

- Ask what the platform can do, not which platform it is: "we should be
  aiming to check capabilities/platform standards, not platform specifics."
  A feature that may be missing is `Option`-typed (`platform.menu`,
  `fileOpener.quickLook`, `window.startDrag`), acted on when present, never
  a `canX` flag beside a no-op. `src/lib/platform/os.ts` is the only OS
  detection.
- Prefer a token that changes per platform over a branch in a component.
  `--ctd-menu-*` gives every menu NSMenu's glass and ink highlight on macOS
  and an opaque panel elsewhere. Never assume transparency exists:
  `data-vibrancy` marks the one window that has it.
- The native menu bar and the page share one table of commands across Rust
  and TypeScript, and the page pushes its state to the menu as it changes
  (`useMenuBarSync`), so a menu item is never stale.
- The grid's column count comes from the window as if the sidebar were
  open, and a resize keeps the top row's first book in place
  (`src/lib/grid-virtual.ts`).
- Select All selects every book, including pages not loaded yet, and
  fetches them when an action runs.
- Digit chords match the physical key, since AZERTY's digit row types "&é"
  unshifted.
- Books dropped back on the window while a drag out is in flight are
  ignored, so dragging a cover out and back doesn't import a copy.

## 9. Undo whatever possible

An action that can be undone acts at once and is undone with ⌘Z. A dialog
is for what can't be.

- Mark as Finished changes the cover at once, and Edit > Undo names it
  ("Undo Mark as Finished"), as NSUndoManager does. One history for the
  library window; a focused field keeps its own typing undo.
- Undo is honest. Every action that changes the library either registers an
  undo or, if it can't be undone, clears the history, so Undo never reaches
  back across a change it can't see (`src/lib/undo-history.ts`). A new
  action picks a side, and the default is to register.
- What can't be undone gets one dialog that says what is and isn't affected
  (ADR 0014), or hold-to-confirm where a dialog would break a flow.

## 10. No pointer interactions on hover

This is desktop Mac software, not a website.

- The arrow cursor everywhere, buttons and navigation included, and the
  I-beam in text, as in AppKit.
- No control appears only under the pointer. A shelf's actions moved from
  hover icons to its right-click menu.
- What the Mac itself does on hover stays: a menu item highlights, and a
  tooltip appears after a pause.

## Where Citadel deviates from the HIG

The complete list. A new deviation is added here with its reason, or it is
a bug.

- **Glass is the popover material, not the sidebar material.** The HIG says
  to choose a material for its meaning, never its colour. The sidebar
  material was built first and rejected on sight: it smeared the desktop
  into a uniform grey, and the popover material lets its colour read
  through (`apply_glass`, `src-tauri/src/window.rs`).
- **The system accent colour is never used.** The HIG has it replace an
  app's own accent. Citadel's accent is ink, so the chrome doesn't compete
  with the covers (principle 2).
- **In a destructive alert Cancel is the default and the destructive button
  is red.** The HIG says not to make Cancel the default, and keeps red for
  actions people didn't choose. Citadel's rule is that Return never
  destroys anything.
- **Alerts don't show the app icon.** It adds nothing.
- **Toolbar buttons are words.** The HIG prefers symbols in a toolbar.
  Principle 6.
- **⌃Tab and ⌃⇧Tab walk the sidebar.** The HIG says to avoid Control and
  gives ⌃Tab to moving between groups of controls. These are the next and
  previous tab keys of Safari and Finder.
- **Hold-to-confirm** (`HoldButton`: Cancel All during an import, Revoke on
  a device password). Not an Apple pattern. It guards an action that can't
  be undone without a dialog in the middle of a flow.
- **Content sits beside the chrome, not beneath it.** Liquid Glass would
  have the covers scroll under the toolbar and sidebar. Glass is
  structural here: the chrome and transient menus, and no translucent
  layer over content.
- **The details drawer lies over the grid.** The HIG's inspector takes a
  column of its own. Lying over the grid, with no scrim, it opens without
  reflowing the covers.

## Not there yet

Where the code falls short of a principle. Don't treat these as precedent.

- Touch controls are 36px, not 44 (7).
- Increase Contrast isn't supported, and Reduce Transparency only in menus
  (7).
- Only Mark as Finished can be undone. Deleting a book to the Trash asks
  every time, where the HIG says not to alert for an undoable deletion (9).
- Desktop has an Appearance setting (Auto, Light, Dark) though it can
  follow the system (1).
- Context menus show key equivalents on macOS, where the HIG keeps them to
  the menu bar. They belong only where there is no menu bar (1, 4).
- Book > Show Details never becomes Hide Details (1).
- Icon-only buttons remain: a file row's Open and Show in Finder, an
  author row's Edit and Delete (which also appear only on hover), and a
  sheet's close button (6, 10).
- On Windows and Linux, Mac habits still show: menus and alerts are generic
  or Mac-shaped, pop-up buttons have the Mac's chevrons, the window has no
  backdrop material, and text sizes are Apple's (4).
- Citadel Help opens the README until there is help to open.

## Undecided

- Whether a click on a book should show its details or only select it, as
  Finder's does.
- Whether principle 10 rules out the 2px lift on a cover under the pointer
  and the background tint on a hovered row or button.
- Whether a sheet keeps its title bar, which a Mac sheet doesn't have.
