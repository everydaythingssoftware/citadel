# Design

## Principles

1. Be more Apple than Apple
1. Accept code complexity if it makes the experience better
1. Adapt to feel native to the user's platform
1. Focus, minimal, restrained. UX first.

## Examples and counterexamples

**Ignore** marks code that exists today and falls short of the principle.
Don't copy it.

### Be more Apple than Apple

Citadel is inspired by Apple's HIG for macOS and iOS, but not beholden to it.
The rules after these examples are this principle applied.

- Do: before building an alert, a menu or a sidebar, find out what the HIG says and how Apple's own apps do it.
  Start there.
- Do: deviate on purpose, with a reason.
  Alerts leave out the app icon, which adds nothing.
- Do: take Apple's ideas further.
  Holding ⌘ shows the sidebar's shortcuts beside each row, which Apple does on iPad and not on the Mac.
- Don't: keep a guideline that looks worse on screen.
  The window's glass was built with Apple's sidebar material first; it turned the desktop behind it grey, so it uses the popover material.
- Ignore: destructive alerts that make Cancel the default button (the HIG gives them no default button at all); context menus that show shortcuts on macOS (the HIG keeps them to the menu bar); Book > Show Details never becoming Hide Details; the desktop Appearance setting, which should follow the system.

#### Every icon with a label

Apple's toolbars are mostly bare symbols.
This is one of the places Citadel goes further.

- Do: say what a button does in words, with or without an icon beside them.
  "Add book…" is a text button in the sidebar.
- Do: leave bare the few icons everyone knows, as Apple does: the sidebar toggle and close buttons.
- Don't: add an icon to every label.
  Sidebar rows have none.
- Ignore: the icon-only Open and Show in Finder buttons on a book's file rows, and Edit and Delete on author rows.

#### Accessible. Period.

- Do: make everything work from the keyboard, meet WCAG AA contrast, and respect the system's text size, reduced motion, increased contrast and reduced transparency.
  Touch targets are at least 44 points.
- Don't: tell anything by colour alone, or trade accessibility against how something looks.
- Ignore: 36px touch controls; no support for Increase Contrast; Reduce Transparency honoured only in menus.

#### Undo whatever possible

The HIG says not to ask before an action people can undo.

- Do: act at once and let people undo.
  Marking a book as finished just happens, and Edit > Undo offers "Undo Mark as Finished".
- Do: have every action that changes the library either register an undo or clear the history (`src/lib/undo-history.ts`).
- Do: ask first only when an action truly can't be undone.
  Ask once, and say what will and won't be affected.
- Don't: confirm something that could be undone.
- Ignore: only Mark as Finished can be undone today, and deleting a book to the Trash asks every time.

### Accept code complexity if it makes the experience better

- Do: build it the harder way when the simple way would feel slightly wrong.
  The grid works out its columns as if the sidebar were always open, so opening the sidebar slides the covers over and never rearranges them.
- Don't: simplify the code at the cost of the person using the app.
  Showing a spinner the moment work starts is the easy option; Citadel holds it back for quick work and keeps it up long enough to read, so nothing flashes (`usePendingGrace`).

### Adapt to feel native to the user's platform

A native Windows app on Windows, a natural Mac app on macOS, built for the browser on the web.
On the desktop, never a website in a window.

- Do: give each platform its own keys and words.
  Windows gets Ctrl+Y, the Recycle Bin and File Explorer.
  The Mac gets the menu bar, and Settings under ⌘, with no gear in the window.
  A browser keeps its own shortcuts, and a book downloads where the desktop app would open it.
- Do: give each platform its own window frame, chosen once at the root (`src/lib/platform/frame.ts`), and keep every page's content the same on all of them.
  The frame is the title bar or toolbar, the sidebar's material and the window's backdrop; the page is everything inside the content panel, from its title and find row down.
  The Mac (and every browser) gets a toolbar across the window, over the sidebar, in the window's vibrancy: Back and Forward, the page's name, its commands.
  Windows gets its own title bar (Back, the pane's toggle, the app's name and the page's, the caption buttons) over Mica, with the page on a layer.
  A development build shows the other frame after `localStorage.setItem("citadel.frame", "windows")` and a reload.
  Every page, All Books included, gets a large serif title (with the trail above it where there is one), which folds into the toolbar as the page scrolls and settles open or folded once the scroll stops.
  All Books once went untitled so the library started at its covers; without its name the page read as unfinished beside the others, so it has its title back.
  The title's line box leaves room for descenders, so no letter or ellipsis is clipped.
  Pages describe their header and controls once (`PageHeader`).
- Do: decide by what the platform can do.
  A feature that may be missing is `Option`-typed (`platform.menu`, `fileOpener.quickLook`).
- Do: use the platform's standard keyboard shortcuts, and define each one once, in the menu bar's table (`MENU_ACCELERATORS`).
- Do: keep the chrome unselectable; content a person would copy opts in with `.ctd-selectable`.
- Do: treat books like files in Finder: ⌘-click and ⇧-click select several, a double-click opens one, dragging one out of the window copies its file.
  Dragging books onto a shelf in the sidebar adds them: the row lights up as a target, and flashes once it has them.
- Don't: ship the Mac's shortcuts with Ctrl swapped in, or branch on the OS inside a component.
- Don't: let the browser show through: its right-click menu, its reload and print keys, images that drag off as web content.
- Ignore: on Windows and Linux, the Mac-shaped menus and alerts, the Mac's chevrons on pop-up buttons, and the plain window with no backdrop.

#### No pointer interactions on hover

- Do: keep the arrow cursor over buttons and links, as in any Mac app.
- Do: put a row's actions in its right-click menu or keep them visible.
  A shelf's Rename and Delete are in its menu.
- Don't: show the pointing hand, or reveal a control only under the pointer.
- Ignore: the buttons that appear on hover on author rows and on device passwords in Sharing.

### Focus, minimal, restrained. UX first.

- Do: confirm an action where it happened (`docs/adr/0014-in-place-feedback.md`).
  A new version waits in a quiet row in the sidebar until you choose to restart.
  Books added to a shelf flash its sidebar row; only when that row is out of view does a banner say where they went, with Undo.
- Do: name an action by what it affects ("Move to Trash", "Delete 2 Books…"), and name a thing by its role ("Combine Books"), not by a book title that could be any length.
- Don't: ask "Are you sure?", add badges or notifications, or let the layout jump when a panel opens.
- Don't: build Calibre's toolbar, twelve buttons where one menu would do.
- Don't: join phrases in UI copy with "·" dot separators.
  Each phrase gets its own line, and an action its own button: under the books, "44 more books are hidden by filters.", then a Clear filters button below it.
- Ignore: the dots in a library card's counts, a device key's "Never used", a server key's "last checked", and metadata search results.

#### Colour comes mostly from the book covers

- Do: draw the interface in ink on marble.
  Selection, the default button and the focus ring are ink (`--ctd-accent`).
- Do: use a colour when it means something: red for a destructive action, green for a finished book, blue for a link, brass for progress and drop targets, one colour per file format on its badge.
- Don't: use the system accent colour, decorative colour, or gradients in chrome.
- Ignore: the brass "Current" pill in Settings.
