# 21. A page for each subject and shelf, with filters in the URL

Status: Accepted - 2026-12-14.

## Context

One route showed books: `/`. An author's books were that route with a search
param (`/?author_id=12`), and so were a series', a tag's and a publisher's,
with one id of each kind at most. A shelf was not in the URL at all. Opening
one copied its text, sort and unread-only into the `useLibraryView` store,
navigated to `/` with the shelf's ids as search params, and kept
`activeShelfId` in localStorage.

Four things were wrong with that:

- **Nothing said what a page was about.** An author's books were All Books
  with a filter. The author was a removable token in the search field, the
  page had no heading, and the sidebar lit All Books.
- **"Books are showing" meant `pathname === "/"`.** The sidebar's lit item,
  Select All, Find, the view commands, New Shelf… and the grid's scroll record
  each compared the pathname. That held only while every list of books was
  the one route.
- **The open shelf was hidden state.** Reload, Back and a copied link could
  not carry it. Whether it was still open was worked out by comparing its
  saved ids with the route's, a stored id could outlive its shelf, and
  changing the text or the sort detached the shelf without saying so.
- **The search text was global.** It lived in the store, so entering a
  subject had to clear it by rule, with an exception for arriving through a
  shelf, and Back to the page that had the text did not bring it back.

The model below, places with filters layered on top, comes from a research
report on library navigation written on the experimental branch
`claude/wizardly-goodall-up4si4` (`reports/Ebook library navigation
patterns.md`). It also asks that Back restore a page with its filters and
text, and that typing not add history entries.

## Decision

**A book page is a place with filters on top.** Six pages show books: All
Books, an author's, a series', a tag's, a publisher's and a shelf's. Authors,
series, tags and publishers are *subjects*. Each book page has:

- a **place**: what the page is about. It comes from the path and never from
  the search params.
- **built-in filters**, fixed by the place: a subject page's is its subject; a
  shelf page's are the shelf's saved text, sort, unread-only and id lists. All
  Books has none.
- **custom filters**: what the viewer adds for the moment. They live in the
  URL's search params, so reload, Back, Forward and a copied link keep them.

| Path | Page | Sidebar item lit |
| --- | --- | --- |
| `/` | All Books | All Books |
| `/authors/$authorId`, `/series/$seriesId`, `/tags/$tagId`, `/publishers/$publisherId` | one subject's books | the subject's list, as on `/authors` |
| `/shelves/$shelfId` | one shelf's books | that shelf |

All six take the same search params: `authors`, `series`, `tags` and
`publishers` (lists of ids), `q` (search text), `sort` and `unread`. An author
narrowed by two tags and some text is `/authors/12?tags=[3,4]&q=dragon`
(the list is percent-encoded in the address).

`src/lib/book-page.ts` is the one module that reads a URL into a page, as
pure functions. `parseBookPageSearch` validates the search of every book-page
route: it drops unknown keys, invalid values, empty lists and duplicates.
`useShowingPage` reads the router's innermost match and is the one answer to
"is a book page showing, and which"; the sidebar, the menu bar and the
shortcuts ask it.

**Where each kind of state lives.**

- **Search text** is in `q` on every book page. A link to a subject or a
  shelf never carries the current page's search, so a subject page simply
  opens without text and Back returns to the page that had it; no rule
  clears it. The field shows typing at once and writes it to the URL after a
  200 ms pause, replacing the history entry; removing a filter adds an entry.
- **Sort and unread-only** stay global preferences, persisted by
  `useLibraryView`, on All Books and subject pages, as they were before. On
  a shelf's page they start from the shelf's saved values, and a change goes
  into `sort` or `unread` in the URL, leaving both the preference and the
  shelf alone.

**Every id list is all-of.** A page's ids are its built-in ones united with
the custom ones, and a book must have every one: two tags means books with
both. A custom filter can therefore only narrow a page. `LibraryBookQuery`
changed from one id of each kind to `author_ids`, `series_ids`, `tag_ids` and
`publisher_ids`, from the contract down to libcalibre's SQL.

**A shelf is open exactly when the URL names it.** Its sidebar row is a link
and nothing is copied into a store. `SmartShelfFilter` stores id lists; the
single-id fields of older shelves are read through `shelfLists` and never
written, so there is no settings migration. Ids are library-local, so a
shelf with any is scoped to its library (`libraryId`) and one without is
listed in every library.

- A shelf's built-in ids show as tokens in the search field that can't be
  removed; custom ids are removable tokens, on every book page.
- A shelf's page whose search has any param is *customised*. It marks the
  shelf's name as edited, and a pull-down there offers **Update Shelf** (saves
  the shelf's filter merged with the search, lists united and `q`, `sort` and
  `unread` overriding, then shows the bare shelf URL; it acts at once, per
  ADR 0014), **Revert** (goes to the bare shelf URL) and **Save as New
  Shelf…** (names a new shelf with the merged filter and goes to it).
- Saving a shelf from All Books or a subject page saves what the page shows,
  the subject included, and goes to the new shelf's page.

**Subject and shelf pages have a heading**: the name, in the serif. A subject
page has a link to its list page above the name, because a book page has no
Back button (Back is a menu command and a key) and the sidebar can be hidden.
The research report advises against such a link, but beside a toolbar Back
button, which Citadel doesn't have. A shelf has no list page, so nothing sits
above its name. All Books has no heading. A page's own subject is no longer a
token.

**The section link goes back to the list as it was left.** A list row's link,
and the row menu's Show Books, leaves on the page it opens, in the entry's
own state, that the list is one history entry back; a browser keeps that
state across a reload. The page's own navigations keep the number: one that
replaces its entry, as typing does, keeps it, and one that adds an entry, as
removing a filter does, adds one, so after a filter is removed the list is
two entries back. A plain click on the section link goes back that many
entries, and the list comes back where the reader left it with the row it was
opened from marked current; a click that asks for another tab or window is
the browser's. Without a number the link navigates to the list as any link
does: a page reached from the book drawer, a shelf, a typed URL or another
page's link has no list behind it. Opening the list at its top is the failure
we accept; going back to the wrong page is not.

**A list comes back where it was left.** The content panel is the page's
scroll region (`SCROLL_REGION.page`), recorded per history entry as the book
grid's is, with the Authors and the Series, Tags and Publishers lists
virtualized over it. Back or Forward to a list's entry restores its offset;
arriving at a list any other way starts at the top.

**A page that can't show says so.** An id that isn't in the library, or a
shelf that is gone or scoped to another library, gets a message with a way to
the subject's list or to All Books. When the library changes, a subject page
goes to its list, a shelf scoped to the old library goes to All Books, and
any other book page drops the ids in its search.

**Old URLs are not supported.** `/?author_id=12` gets no redirect: the parser
drops the unknown key and the page is All Books. Citadel has few users and is
mostly a desktop app, so a redirect would be code with almost no one to use
it.

## Alternatives considered

- **Inferring the place from the filters.** The experimental branch kept one
  route. A page was about the first author in its list, else the first
  series, and a `scope` search param marked a tag or publisher as the page
  rather than a filter on it. The open shelf was a stored id plus a
  comparison of the shelf's place with the route's. One list then meant two
  things, and every reader of the URL had to repeat the inference. A path
  says it once.
- **Keeping shelf identity out of the URL.** This was the earlier design, on
  purpose: the route stayed clean and the open shelf was restored from
  localStorage on relaunch. It is the hidden state described above.
- **Keeping the search text in a store.** It survives quitting the app, but
  needs the rule that clears it on entering a subject, and Back can't
  restore it.

## Consequences

- The stored active shelf, the comparisons that guessed it, the rule that
  cleared the search text and the `pathname === "/"` checks are gone. New
  code asks `useShowingPage` and reads search params through
  `parseBookPageSearch`.
- Back and Forward return to a page as it was left: place, added filters and
  text. On a shelf's page, sort and unread-only too. The six book pages share
  one grid above the routes, and a page's books are kept for its way back, so
  a page visited before returns in its arriving frame: its own books at the
  offset it was left at, with no loading state and no scroll correction after
  it. A page never visited still shows loading while its query runs.
- A subject's page remembers the list it was opened from: its section link
  returns to that list's entry, scrolled as it was left, with the opened row
  marked current and with an `aria-current` for assistive technology.
- Search text no longer survives quitting the desktop app, and neither does
  an open shelf: the app opens on All Books. We accepted this.
- A list and its pages are sibling route files (`authors.index.tsx`,
  `authors.$authorId.tsx`): a child of a plain `authors.tsx` would nest
  inside the list page, which has no outlet, and never render.
- With any series among a page's ids, the whole result is fetched and sorted
  by series index in the frontend, and the sort control is disabled, as on a
  series' page before.

Known limits:

- Shelves are stored per device: in the desktop's settings file, or in the
  browser's localStorage on the web. A shelf URL means something only on the
  device that has the shelf; elsewhere it shows "This shelf isn't available".
- A shelf's saved text and extra text do not combine. The query takes one
  text, so `q` replaces the shelf's; an empty `q` means "no text".
- Nothing in the UI adds a custom id filter yet. Today they arrive by URL; a
  later change adds the control.
- A shelf's built-in id tokens are always shown and can't be removed from
  its page. Hiding them until the shelf is edited, and removing a built-in
  filter, are later work.
- On the web a shelf is never scoped to a library. The web app has no active
  library id where the desktop has one, so `libraryId` is not written, and a
  shelf with ids would show in whichever library the server serves. This was
  so before this change.
- A list's search field is not in the URL: coming Back to a list restores its
  scroll but not the text that narrowed it, so that offset may fall in a
  different list.
- The row a list was opened from is kept in the session's memory, keyed by
  the list's history entry. A reload keeps the entry's number and scroll, but
  the list comes back with no row marked.
