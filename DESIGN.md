# Design

## Principles

1. **More Apple than Apple.** Inspired by Apple's HIG for macOS and iOS, not
   beholden to it. Most of Citadel's rules are this principle applied:
   - Focused, minimal, restrained.
   - Every icon with a label.
   - Accessible. Period.
   - Undo whatever possible.
2. **Colour comes mostly from the book covers.**
3. **Feels like a native desktop application,** not a website.
   - No pointer interactions on hover.
4. **Built for the platform you use it on.** A native Windows app on
   Windows, a natural Mac app on macOS, built for the browser on the web.
5. **Accept complexity to make the experience better.**

## Examples and counterexamples

**Ignore** marks code that exists today and falls short of the principle.
Don't copy it.

### 1. More Apple than Apple

- Do: before building an alert, a menu or a sidebar, find out what the HIG
  says and how Apple's own apps do it. Start there.
- Do: deviate on purpose, with a reason. A destructive alert makes Cancel
  the default button, against the HIG, so Return can never delete anything.
  Alerts leave out the app icon.
- Do: take Apple's ideas further. Holding ⌘ shows the sidebar's shortcuts
  beside each row, which Apple does on iPad and not on the Mac.
- Don't: keep a guideline that looks worse on screen. The window's glass was
  built with Apple's sidebar material first; it turned the desktop behind it
  grey, so it uses the popover material.
- Ignore: context menus that show shortcuts on macOS (the HIG keeps them to
  the menu bar); Book > Show Details never becoming Hide Details; the
  desktop Appearance setting, which should follow the system.

#### Focused, minimal, restrained

- Do: confirm an action where it happened
  (`docs/adr/0014-in-place-feedback.md`). A new version waits in a quiet row
  in the sidebar until you choose to restart.
- Do: name an action by what it affects ("Move to Trash", "Delete 2
  Books…"), and name a thing by its role ("Combine Books"), not by a book
  title that could be any length.
- Don't: ask "Are you sure?", add badges or notifications, or let the
  layout jump when a panel opens.
- Don't: build Calibre's toolbar, twelve buttons where one menu would do.

#### Every icon with a label

Apple's toolbars are mostly bare symbols. This is one of the places Citadel
goes further.

- Do: say what a button does in words, with or without an icon beside
  them. "Add Book…" is a text button in the toolbar.
- Do: leave bare the few icons everyone knows, as Apple does: the sidebar
  toggle and close buttons.
- Don't: add an icon to every label. Sidebar rows have none.
- Ignore: the icon-only Open and Show in Finder buttons on a book's file
  rows, and Edit and Delete on author rows.

#### Accessible. Period.

- Do: make everything work from the keyboard, meet WCAG AA contrast, and
  respect the system's text size, reduced motion, increased contrast and
  reduced transparency. Touch targets are at least 44 points.
- Don't: tell anything by colour alone, or trade accessibility against how
  something looks.
- Ignore: 36px touch controls; no support for Increase Contrast; Reduce
  Transparency honoured only in menus.

#### Undo whatever possible

The HIG says not to ask before an action people can undo.

- Do: act at once and let people undo. Marking a book as finished just
  happens, and Edit > Undo offers "Undo Mark as Finished".
- Do: have every action that changes the library either register an undo
  or clear the history (`src/lib/undo-history.ts`).
- Do: ask first only when an action truly can't be undone. Ask once, and
  say what will and won't be affected.
- Don't: confirm something that could be undone.
- Ignore: only Mark as Finished can be undone today, and deleting a book to
  the Trash asks every time.

### 2. Colour comes mostly from the book covers

- Do: draw the interface in ink on marble. Selection, the default button and
  the focus ring are ink (`--ctd-accent`).
- Do: use a colour when it means something: red for a destructive action,
  green for a finished book, blue for a link, brass for progress and drop
  targets, one colour per file format on its badge.
- Don't: use the system accent colour, decorative colour, or gradients in
  chrome.
- Ignore: the brass "Current" pill in Settings.

### 3. Feels like a native desktop application

- Do: keep the chrome unselectable; content a person would copy opts in
  with `.ctd-selectable`.
- Do: use the platform's standard keyboard shortcuts, and define each one
  once, in the menu bar's table (`MENU_ACCELERATORS`).
- Do: treat books like files in Finder: ⌘-click and ⇧-click select several,
  a double-click opens one, dragging one out of the window copies its file.
- Don't: let the browser show through: its right-click menu, its reload and
  print keys, images that drag off as web content.

#### No pointer interactions on hover

- Do: keep the arrow cursor over buttons and links, as in any Mac app.
- Do: put a row's actions in its right-click menu or keep them visible. A
  shelf's Rename and Delete are in its menu.
- Don't: show the pointing hand, or reveal a control only under the
  pointer.
- Ignore: the buttons that appear on hover on author rows and on device
  passwords in Sharing.

### 4. Built for the platform you use it on

- Do: give each platform its own keys and words. Windows gets Ctrl+Y, the
  Recycle Bin and File Explorer. The Mac gets the menu bar, and Settings
  under ⌘, with no gear in the window. A browser keeps its own shortcuts,
  and a book downloads where the desktop app would open it.
- Do: decide by what the platform can do. A feature that may be missing is
  `Option`-typed (`platform.menu`, `fileOpener.quickLook`).
- Don't: ship the Mac's shortcuts with Ctrl swapped in, or branch on the OS
  inside a component.
- Ignore: on Windows and Linux, the Mac-shaped menus and alerts, the Mac's
  chevrons on pop-up buttons, and the plain window with no backdrop.

### 5. Accept complexity to make the experience better

- Do: build it the harder way when the simple way would feel slightly
  wrong. The grid works out its columns as if the sidebar were always open,
  so opening the sidebar slides the covers over and never rearranges them.
- Don't: simplify the code at the cost of the person using the app. One set
  of shortcuts for every platform was the easy option; principle 4 is what
  Citadel does instead.
