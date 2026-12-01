# Design

Citadel's five design principles, each with examples from the app. This is
not a list of features: what a screen does is in the code and its comments.
`PRODUCT.md` says who Citadel is for; `docs/adr/0014-in-place-feedback.md`
says when to ask and when to act. Tokens live in `src/styles.css` (`--ctd-*`,
light and dark via `data-theme` on `<html>`).

Examples are marked against Apple's Human Interface Guidelines: **Follows**,
**Breaks** (with the reason), or **Beyond** (the HIG is silent and Citadel
goes further). A new break is fine. It needs its reason written beside it,
here or in the code.

## 1. More Apple than Apple

Inspired by Apple's HIG for iOS and the Mac, but not beholden to it. The HIG
isn't enough on its own: decisions need taste. 110% is good; 100% is an odd
middle ground. Lineage: Things, Bear, NetNewsWire, Apple Books.

**Where Apple publishes a number, use it exactly.**

- **Follows**: every font size is one of Apple's text styles, by role
  (`--ctd-text-body`, `--ctd-text-title-2`, …; the table of sizes and roles
  is at the top of the type tokens in `styles.css`). Each has the HIG's
  macOS size and its iOS size, and the token switches under
  `pointer: coarse`. Line heights and weights are Apple's too. CSS picks a
  style, never a raw size, and never writes a second size for touch.
- **Follows**: one height for every regular control
  (`--ctd-control-height`, 24px, an AppKit regular control), so fields,
  pop-ups and buttons share a row. Sidebar rows are a source list's: 13px
  text on 28px rows.
- **Follows**: an alert is an NSAlert. Its title names the action ("Delete
  “Middlemarch”?"), one line says what is and isn't affected, and the
  buttons are verbs. A sheet is modal, and a click outside does nothing.

**Where the guideline and the eye disagree, build both and keep the one
that looks right.**

- **Breaks**: the window's glass is AppKit's popover material, not the
  sidebar material Apple's own apps use. The HIG says to choose a material
  for its meaning, never for the colour it gives. The sidebar material was
  built first and rejected on sight: it smeared the desktop into a uniform
  grey, and the popover material lets its colour read through (`apply_glass`,
  `src-tauri/src/window.rs`).
- The focus ring was tried in ink and in an accent colour, side by side.
  Ink stayed.

**Where Citadel has a better rule, it wins.**

- **Breaks**: in a destructive alert Cancel is the default button and the
  destructive one is red text. The HIG says not to make Cancel the default,
  and keeps red for actions people didn't choose. Citadel's rule is that
  Return never destroys anything. "Forget “Fiction”?" **follows** the HIG
  by contrast: Forget is the default and not red, because nothing is
  deleted.
- **Breaks**: deleting a book asks every time, where the HIG says not to
  alert for common, undoable deletions. Undo has to be real support in the
  data layer, and it is kept for actions frequent enough to need it
  (ADR 0014).
- **Beyond**: holding ⌘ shows each sidebar row's key, an iPad idea brought
  to the desktop.
- **Beyond**: hold-to-confirm (`HoldButton`) guards an action that would
  otherwise need a dialog in the middle of a flow: Cancel All during an
  import, Revoke on a device password. It isn't an Apple pattern. With the
  ink palette, the dim on finished books and the covers, it is Citadel's
  own character.

## 2. Colour mostly comes from the book covers

The chrome is marble and charcoal ink, drawn from the app icon. Colour
elsewhere is rare and always means something.

- **Breaks**: `--ctd-accent` is ink (near-black in light, marble-white in
  dark) for the default button, the selection, menu highlights and the focus
  ring. The HIG has the person's system accent colour replace an app's own;
  Citadel never reads it, so the chrome doesn't compete with the covers.
- **Follows**: the HIG's own advice for apps with rich content, "prefer a
  monochromatic appearance for toolbars and tab bars".
- The colours Citadel does have each mark one state, never decoration: link
  blue (`--ctd-text-link`) for links in prose, red for danger, brass
  (`--ctd-brass`) for time and drop targets, green (`--ctd-success`) for a
  finished book. State is never told by colour alone: a destructive menu
  item also says so in its words.
- The one decorative use is the file-format badge, coloured after Finder's
  document icons. Like Finder's, it fades in a background window.
- Type follows the same split. Chrome is the system font; a book's title
  may be serif (`--ctd-font-serif`).
- Shadow and motion are spent the same way, on covers and on overlays
  (menus, sheets, the drawer). Lists and grids are flat, separated by
  `--ctd-border` hairlines. No gradients in chrome; the shading on a
  generated cover is content.
- **Breaks**: a cover you can open lifts 2px under the pointer, where the
  Mac has almost no hover motion. Everything else answers a hover with a
  background tint.

## 3. Citadel must feel like a native desktop application

It runs in a webview. Nothing should give that away.

- Chrome can't be selected (`user-select: none` on the root); what a person
  would copy opts back in with `.ctd-selectable`. ⌘A never selects the
  window. Links and images don't drag out as web content. The browser's
  menu (Reload, Save Image As…) appears only in text.
- **Follows** AppKit: the arrow cursor everywhere, buttons and navigation
  included, and the I-beam in text. A link in running text gets the
  pointing hand, which the HIG keeps for exactly that.
- **Follows**: in a background window the chrome steps down and the glass
  goes flat. The HIG notes that custom chrome has to do this work itself
  (`data-window-inactive`).
- **Follows**: the window can always be dragged, closing it leaves the app
  in the Dock, and menus appear at once and fade only on dismissal.
- **Follows**: the menu bar is the source of truth for commands. Each chord
  is defined once (`MENU_ACCELERATORS` in `src-tauri/src/menu/`), and
  Settings › Shortcuts is built from the same table
  (`src/lib/shortcut-list.ts`). Menu items dim, never vanish, and their
  titles say what they'll act on ("Open 15 Books", "Undo Mark as
  Finished").
- **Follows**: standard chords keep their meaning (⌘, ⌘Z ⇧⌘Z ⌘A ⌘F ⌘W).
  ⌘I is Show Details, the Get Info reuse the HIG allows. ⌘[ and ⌘] are
  Back and Forward, as in Finder and Safari.
- **Breaks**: ⌃Tab and ⌃⇧Tab walk the sidebar. The HIG says to avoid
  Control and gives ⌃Tab to moving between groups of controls; these are
  the next and previous tab keys of Safari and Finder.
- Typing wins. While a field, sheet or alert has the keyboard, the Book
  menu stands down, so ⌘⌫ deletes text, not books, and the field keeps its
  own Undo and Select All.
- **Follows**: Undo works like NSUndoManager, one history for the window.
  Every action that changes the library either registers an undo or clears
  the history, so Undo never reaches back across a change it can't see. A
  new action picks a side.
- Books behave like files in Finder: ⌘-click and ⇧-click build a selection,
  a double-click opens the file in its own app, Space is Quick Look, and a
  cover dragged out of the window copies its file.

## 4. Built for the platform you use it on

Citadel feels like a native Windows app on Windows, a natural Mac app on
macOS, and like it was built for the browser on the web. It is more complex
inside to feel just right wherever it runs, and that complexity is accepted.

- **Keys.** macOS uses ⌘; Windows and Linux get their own chords, not the
  Mac's spelled with Ctrl: Redo is also Ctrl+Y, Back is Alt+←, Delete
  deletes, Show Details is also Alt+Enter. Menus show a chord only where
  it works, as "⌘I" or "Ctrl+I". Digit chords match the physical key,
  since AZERTY's digit row types "&é" unshifted.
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

How the code carries this:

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

Not there yet on Windows and Linux, where Mac habits still show: menus and
alerts are generic or Mac-shaped, not the platform's own; pop-up buttons
have the Mac's chevrons; the window has no backdrop material; text sizes are
Apple's.

## 5. A focused, minimal, restrained UI

The app recedes. Few controls, plain words, nothing that moves or asks
without need.

- **Ask rarely, confirm in place** (ADR 0014). Frequent actions act at once
  and can be undone: Mark as Finished changes the cover, and Edit > Undo
  names it. Rare, deliberate ones get one dialog. No "Are you sure". A
  banner is only for what is out of view.
- An update is a quiet row in the sidebar's footer, "Citadel 1.4 is ready".
  No dialog at launch, badge, notification or automatic restart; ignored,
  it installs at quit.
- **Content holds still.** Pages sit in one opaque panel, and chrome moves
  around it. The details drawer lies over the right of the grid with no
  scrim, so the grid doesn't reflow and the covers beside it stay live. A
  sidebar toggle slides the grid instead of reflowing it. Scrollbars
  overlay and never shift content. Its placement **breaks** the HIG's
  inspector, which takes a column of its own; its behaviour **follows** it
  (non-modal, trailing side, following the selection).
- **Nothing flashes.** Work that finishes within 300ms shows only its
  result, and a loading state that does appear stays 600ms
  (`usePendingGrace`). A hint waits before it first shows, then returns at
  once if asked for again (`useShowDelay`). State changes take 120–200ms;
  `prefers-reduced-motion` is honoured globally.
- **One press does one thing.** Escape closes the details; the next Escape
  clears the selection.
- **Few controls.** Calibre's "twelve buttons where one menu would do" is
  the anti-reference. A shelf's Rename and Delete are a right-click menu,
  not hover icons. Page headers are compact rows of controls, not hero
  titles. Search sits above the grid it filters (**follows** the HIG's
  inline search).
- **Breaks**: no icon-only buttons unless the meaning is truly obvious,
  where the HIG prefers symbols in a toolbar. "Add Book…" is a bordered
  text button.
- Buttons: `primary` (filled ink) only for the default, the one Return
  presses; `default` (bordered) for the rest; `danger` is red text and
  never the default.
- **Plain words.** The action's own name carries its scope: "Forget",
  "Move to Trash", "Delete 2 Books…". Sentence case for titles, headings,
  buttons and tooltips; title case for menu items and "…" on anything that
  opens a dialog (**follows**).
- **Beyond**: no ALL CAPS anywhere, in CSS or in copy. Text is written the
  way it shows, and sources get their names ("Open Library", not
  "OPENLIBRARY").
- **Beyond**: no user text in fixed-size chrome. A title, an author or a
  file name can be any length, so buttons, sheet titles, menu items and
  pills name the thing by its role ("Combine Books"), and the text itself
  goes in content, where it can wrap. Alert titles that quote a name are a
  temporary exception.
- Restraint includes legibility: WCAG AA. `--ctd-ink-soft` stays at 4.5:1
  or better on `--ctd-bg`; keep it there when tuning the palette.

## Breaks nobody has explained

Each of these departs from the HIG with no reason on record. Don't treat
them as precedent: each is a decision to write down above, or a bug.

- Touch controls are 36px; the HIG's minimum target is 44pt.
- A click shows a book's details as well as selecting it; Finder's click
  only selects.
- Content sits beside the glass; Liquid Glass would have it scroll beneath
  the sidebar and toolbar.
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
