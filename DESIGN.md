# Design

Citadel's design principles. What a screen does is in the code; this says
what to aim for. `PRODUCT.md` says who Citadel is for. Tokens live in
`src/styles.css` (`--ctd-*`, light and dark via `data-theme` on `<html>`).

## 1. More Apple than Apple

Apple's Human Interface Guidelines, for the Mac and iOS, are the guide.
Follow them unless a deviation is listed below. Where they are silent, go
further in the same direction.

- Use Apple's numbers. Font sizes are Apple's text styles
  (`--ctd-text-body`, `--ctd-text-title-2`, …), never a raw size. Regular
  controls share one height (`--ctd-control-height`).
- When the guideline and the eye disagree, build both and decide on seeing
  them.

## 2. Colour mostly comes from the book covers

- The accent (`--ctd-accent`) is ink: near-black in light, marble-white in
  dark. The system accent colour is never used.
- Every other colour marks one state: blue for links in prose, red for
  danger, brass for time and drop targets, green for a finished book.
  File-format badges are the only decorative colour.
- Chrome is the system font; serif is for book titles. Shadows are for
  covers and overlays. No gradients in chrome.

## 3. Citadel must feel like a native desktop application

Nothing should give away the webview.

- Chrome can't be selected, dragged out or right-clicked like a web page
  (`src/lib/chrome-guards.ts`). Content a person would copy opts in with
  `.ctd-selectable`.
- Use native keyboard shortcuts. Each is defined once, in the menu bar
  (`MENU_ACCELERATORS`, `src-tauri/src/menu/`); the page and Settings ›
  Shortcuts read that table.
- While someone is typing, the field's commands win over the library's.
- Books behave like files in Finder: selection, double-click, Quick Look,
  dragging out.

## 4. Built for the platform you use it on

A native Windows app on Windows, a natural Mac app on macOS, built for the
browser on the web.

- Each platform gets its own keys, words and window chrome, not the Mac's
  translated: Ctrl+Y, "Recycle Bin", a Settings gear where there is no app
  menu. A browser keeps its own shortcuts.
- Ask what the platform can do, not which one it is. A feature that may be
  missing is `Option`-typed (`platform.menu`, `fileOpener.quickLook`);
  `src/lib/platform/os.ts` is the only OS detection.
- Prefer a token that changes per platform (`--ctd-menu-*`) over a branch
  in a component. Never assume transparency exists.

## 5. A focused, minimal, restrained UI

- Ask rarely and confirm in place (`docs/adr/0014-in-place-feedback.md`).
  No "Are you sure", badges or notifications.
- Content holds still. Chrome opening, closing or resizing never reflows
  or shifts it.
- Nothing flashes: loading and hints are instant or readable
  (`usePendingGrace`, `useShowDelay`). State changes take 120–200ms.
- Plain words. An action's name says what it affects ("Move to Trash",
  "Delete 2 Books…"). Sentence case; title case in menus; "…" on anything
  that opens a dialog; no ALL CAPS.
- No user text in fixed-size chrome. Buttons, titles and menu items name a
  thing by its role ("Combine Books"); the text itself goes where it can
  wrap.
- One filled (`primary`) button per form, sheet or alert: the one Return
  presses.

## 6. Every icon with a label

An icon never stands alone for an action. The exceptions are ones Apple
makes too: the sidebar toggle and close buttons. Not every label needs an
icon.

## 7. Accessible. Period.

- WCAG AA contrast (`--ctd-ink-soft` stays at 4.5:1 on `--ctd-bg`). State
  is never told by colour alone.
- Everything works from the keyboard.
- System settings are honoured: text size, reduced motion, increased
  contrast, reduced transparency.
- Touch targets are 44pt.

## 8. Citadel accepts complexity to make the experience better

When the simple implementation would feel slightly wrong, take the
complicated one. The grid computes its columns as if the sidebar were open,
so a toggle slides the covers and never reflows them.

## 9. Undo whatever possible

- An action that can be undone acts at once, and Edit > Undo names it
  ("Undo Mark as Finished").
- Every action that changes the library registers an undo or, if it can't,
  clears the history (`src/lib/undo-history.ts`).
- What can't be undone gets one dialog, or hold-to-confirm (`HoldButton`)
  where a dialog would break a flow.

## 10. No pointer interactions on hover

This is desktop Mac software, not a website. The arrow cursor everywhere,
buttons and links included. No control appears only under the pointer.

## Deviations from the HIG

- **Glass is the popover material**, not the sidebar material. The sidebar
  material smeared the desktop into a uniform grey.
- **No system accent colour** (principle 2).
- **Cancel is the default in a destructive alert**, and the destructive
  button is red, so Return never destroys anything.
- **Alerts don't show the app icon.** It adds nothing.
- **Toolbar buttons are words** (principle 6).
- **⌃Tab and ⌃⇧Tab walk the sidebar**, as they walk tabs in Safari and
  Finder.
- **Hold-to-confirm** isn't an Apple pattern (principle 9).
- **Content sits beside the chrome, not beneath the glass.** Glass is for
  chrome and menus only.
- **The details drawer lies over the grid** instead of taking its own
  column, so opening it doesn't reflow the covers.

## Not there yet

Code that falls short of a principle. Don't copy it.

- Touch controls are 36px (7).
- Increase Contrast isn't supported; Reduce Transparency only in menus (7).
- Only Mark as Finished can be undone (9).
- Desktop has an Appearance setting; it should follow the system (1).
- Context menus show shortcuts on macOS; they belong in the menu bar (1).
- Book > Show Details never becomes Hide Details (1).
- Icon-only buttons on file rows and author rows; the author rows' appear
  only on hover (6, 10).
- Windows and Linux still show Mac habits: menus, alerts, pop-up chevrons,
  no window backdrop (4).
