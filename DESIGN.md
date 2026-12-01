# Design

These are the principles Citadel's interface is designed by. They say what
to aim for. The code says what each screen does today, and it doesn't always
live up to them yet; where the two disagree, the principle is right.

## 1. More Apple than Apple

Citadel is inspired by Apple's Human Interface Guidelines for macOS and iOS,
but not beholden to them. The HIG is well thought out, so every design starts
there: before building an alert, a menu or a sidebar, find out what the HIG
says and how Apple's own apps do it.

We deviate in a few places, on purpose, where we think we can do better. A
destructive alert makes Cancel the default button, which the HIG advises
against, so that pressing Return can never delete anything. Alerts leave out
the app icon. Selection is drawn in ink, not the system accent colour.

"More Apple than Apple" also means taking Apple's ideas further than Apple
does. Holding ⌘ shows the sidebar's shortcuts beside each row, which Apple
does on iPad and not on the Mac.

## 2. Colour mostly comes from the book covers

The interface is drawn in ink on marble: near-black, near-white and the
greys between. A library's colour is in its covers, and the interface stays
out of their way.

Citadel does use other colours, sparingly, and each one means something: red
for a destructive action, green for a finished book, blue for a link, brass
for progress and drop targets, and a colour for each file format on its
badge. Don't add colour as decoration.

## 3. Citadel must feel like a native desktop application

Citadel is built with web technology, and nobody using it should be able to
tell. That rules out much of what a web page does by default: text in the
toolbar and sidebar can't be selected, images can't be dragged off as web
content, and a right-click never shows the browser's menu.

It also means doing what desktop apps do: a real menu bar on macOS, the
platform's standard keyboard shortcuts, ⌘-click and ⇧-click to select
several books, and dragging a book out of the window to copy its file.

## 4. Citadel is built for the platform you use it on

It feels like a native Windows app on Windows, a natural Mac app on macOS,
and like it was built for the browser on the web.

A Windows user gets Ctrl+Y for Redo, the Recycle Bin and File Explorer, not
the Mac's shortcuts and words with Ctrl swapped in. A Mac user gets the menu
bar, and Settings under ⌘, with no gear in the window. In a browser, Citadel
leaves the browser's own shortcuts alone and downloads a book where the
desktop app would open it.

In code, decide by what the platform can do, not by which platform it is.

## 5. A focused, minimal, restrained UI

Citadel manages a library. Each screen shows what that job needs and little
else. Calibre is the counter-example: a toolbar of twelve buttons where one
menu would do.

The restraint covers behaviour too. Citadel doesn't interrupt: no "Are you
sure?", no badges, no notifications. An action is confirmed where it
happened (`docs/adr/0014-in-place-feedback.md`). A new version waits in a
quiet row in the sidebar until you choose to restart. The layout doesn't
jump when a panel opens.

## 6. Every icon with a label

An icon on its own makes people guess, so a button says what it does in
words, with or without an icon beside them. The exceptions are the few icons
everyone already knows, which Apple leaves bare too: the sidebar toggle and
close buttons.

It doesn't run the other way. A label doesn't need an icon.

## 7. Accessible. Period.

Accessibility is not a later pass, and it is never traded against how
something looks. Everything works from the keyboard. Text and controls meet
WCAG AA contrast. Nothing is told by colour alone. The system's settings for
text size, reduced motion, increased contrast and reduced transparency are
respected. Touch targets are at least 44 points.

## 8. Citadel accepts complexity to make the experience better

When the simple way to build something would feel slightly wrong to use,
build it the harder way. The complexity belongs in the code, never in front
of the person using the app.

Principle 4 is the largest example: one set of shortcuts and words for every
platform would be far simpler to build. A smaller one: the grid works out
its columns as if the sidebar were always open, so that opening the sidebar
slides the covers over and never rearranges them.

## 9. Undo whatever possible

Let people undo an action in preference to asking them to confirm it.
Marking a book as finished happens at once, and Edit > Undo offers "Undo
Mark as Finished".

Only an action that truly can't be undone asks first. It asks once, and says
what will and won't be affected.

## 10. No pointer interactions on hover

This is desktop Mac software, not a website. The cursor stays an arrow over
buttons and links, as it does in any Mac app, and no control appears only
when the pointer passes over it.
