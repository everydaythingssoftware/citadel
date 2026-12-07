# Book apps survey, part 2: navigation of a book collection (Apple Books, Open Library, LibraryThing, BiblioCommons, desktop readers, Jellyfin/Plex)

Research date: 2026-12-07. Access notes: openlibrary.org timed out or returned 500/empty for every page fetch during this session, so Open Library findings come from search-result snapshots and Open Library's own blog and docs. wiki.librarything.com returned 403. GitHub issue bodies could not be read through the API (access was blocked), but issue titles and two issue pages fetched over the web were readable. Claims marked "(unverified, from background knowledge)" are not sourced and should not be stated as fact.

## 1. Apple Books (macOS, iOS/iPadOS)

### Takeaway
Apple Books' library is built around collections, not entity pages. It has default collections (Want to Read, Finished, Audiobooks, and others) plus user collections, a sort control (Recent, Title, Author, Manual), and a Grid/List toggle. Series are the only author-like entity it groups automatically: they appear as a stack you open, and the stack can show items you don't own yet. The documentation describes no Authors or Genres browsing in the library. The only way to group by author or genre is to make your own collection.

### Cited Findings
- iPhone: books are "automatically sorted into collections, such as Audiobooks, Want to Read, and Finished." Users can create their own collections ("Tap Library… then tap New Collection"). — [Apple iPhone User Guide: Organize books](https://support.apple.com/guide/iphone/organize-books-iphab219b91/ios)
- iPhone sort options: "Tap Recent, Title, Author, or Manual." Display: "Tap Grid or List." "Hide Book" removes a book from the library and from collections. — [Apple iPhone User Guide: Organize books](https://support.apple.com/guide/iphone/organize-books-iphab219b91/ios)
- The iPhone guide's version selector runs up to iOS 27. The Organize article doesn't mention series, filters or library search. — [same](https://support.apple.com/guide/iphone/organize-books-iphab219b91/ios)
- Older iOS guides describe Library as showing "all of the books, audiobooks, series, samples, and PDFs." Some versions put the sort control at the bottom of the list; newer ones put it in a More menu. — [iPhone User Guide (iOS 15)](https://support.apple.com/en-kg/guide/iphone/iphab219b91/15.0/ios) (search-result summary)
- Mac: you open Books or another collection from the sidebar, under the "Library" heading. Sort is in the More menu at the top right, under "Sort by." — [Books User Guide for Mac: series](https://support.apple.com/guide/books/ibks14f2de72/mac)
- Mac series: books in the same series "appear in a stack"; double-click to open it. Inside the stack, unpurchased items show a price, purchased items show iCloud download status, and "Find similar series by scrolling to the bottom." This is a what-next suggestion built into the series view. — [Books User Guide for Mac](https://support.apple.com/guide/books/ibks14f2de72/mac)
- Mac series view filter, under "Choose which items to view": **All in Series / Purchases / Not Finished**. — [same](https://support.apple.com/guide/books/ibks14f2de72/mac)
- The Mac guide suggests custom collections "for favorite authors, genres, or book club picks." Users make author and genre groupings by hand; the library has no built-in pages for them. — [Books User Guide for Mac (landing)](https://support.apple.com/guide/books/browse-books-in-your-library-ibkb3dcc8f81/mac)
- Complaint: on macOS 26, a user reports you can add a book to a collection "but you cannot access the 'Collections' themselves." — [Apple Community thread](https://discussions-jp-prz.apple.com/thread/256148469)
- Complaint: users ask how to show series books individually instead of as a stack. — [MacRumors forum](https://forums.macrumors.com/threads/how-to-make-books-appear-individually-in-the-books-library-instead-of-grouped-as-a-series.2361034). A user discussion also reports series can't be hidden on the Library home. — [Apple Community: sorting library](https://discussions-cn-prz.apple.com/thread/255915088) (search-summary only; may be outdated)
- iOS 27.2 (beta, Oct 2026) Books changes are limited to the reading view (a new three-dot menu). Nothing changed in library navigation. — [9to5Mac, 2026-10-06](https://9to5mac.com/2026/10/06/ios-27-2-gives-apple-books-new-design-updates-as-iphone-duo-nears/)
- History: the iOS 12 redesign introduced the Library screen with format counts and default collections such as Want To Read and Downloaded. — [TidBITS 2018](https://tidbits.com/2018/09/21/inside-ios-12-there-is-no-i-in-books/)

### Inferences
- Apple's model: a flat library plus collections, which work like smart or manual shelves. Series is the one automatic grouping, and it mixes in titles you don't own, as storefront and library at once. There's no author page in the library. Tapping an author goes to the Book Store (unverified, from background knowledge).
- The series filter (All in Series / Purchases / Not Finished) is a compact answer to "what do I read next in this series."

### Gaps
- The exact current sidebar list on Mac and iPad (for example Home, Book Store, Audiobook Store, then Library: All, Want to Read, Finished, Books, Audiobooks, PDFs, My Samples, Downloaded, plus user collections) is not confirmed by a fetched doc. It is from background knowledge.
- Library search scope and suggestions weren't documented in the pages I fetched.

## 2. Open Library

### Takeaway
Open Library uses a two-tier Works/Editions model (FRBR-like). Author pages list works with a sort menu, and subjects are browsable pages. The site's content couldn't be fetched directly, so the details come from snapshots.

### Cited Findings
- Two-tier model: "a two-tired database with Works and Editions." — [Open Library: FRBRization](https://openlibrary.org/about/frbrization) (via search snippet)
- 2020 redesign: the site started with one page per edition, then moved to grouping editions under a Work page, where the Japanese, Spanish and English editions of a book "all appear in a tidy editions table on a single Work Page." — [Open Library blog, 2020-07-08](https://blog.openlibrary.org/2020/07/08/re-thinking-open-librarys-book-pages/)
- Author page sort menu: **Most Editions, First Published, Most Recent, Top Rated, Reading Log, Trending, Random, Subjects** (one older snapshot lacks Trending and Subjects). — [author page snapshot](https://openlibrary.org/authors/OL2701609A/Edward_Bryant) (search-result summary)
- Default author-page sort was chosen in 2009 as number of editions. A developer proposed two sorts, "By # of editions & first publish date." — [Launchpad bug 338323](https://bugs.launchpad.net/bugs/338323)
- An author page links to works by the author, subjects the author has written on, and related authors. — [Open Library about/lib](https://openlibrary.org/about/lib) (search-result summary)
- Author pages show a running count, for example "12765 works." Pagination uses `?page=N`. — [Anonymous author page](https://openlibrary.org/authors/OL2604010A/Anonymous?page=4) (search title)
- The search API returns works by default; editions are nested. — [Search API docs](https://openlibrary.org/dev/docs/api/search)

### Inferences
- The author page is one flat list of works, sortable by popularity signals (edition count, reading-log count, rating, trending). It is not grouped by series. Series is a librarian-editable field, not a structural grouping.
- The "Reading Log" sort uses the public Want to Read / Currently Reading / Already Read shelves as a popularity signal. The shelf names are from background knowledge.

### Gaps
- Subject page layout (`/subjects/<name>`, which I believe shows related subjects, people, places, times, prolific authors and publishing history) could not be verified: the fetch failed.
- Lists, Reading Log UI, and series display on work pages weren't verified.

## 3. LibraryThing

### Takeaway
LibraryThing treats Works, Authors and (since 2020) Series as first-class pages. Series pages hold ordered "groups" (a core group plus omnibus and short-story groups). A user's own catalog is a configurable table with up to 5 display styles, plus tags and collections as filters. Zeitgeist is a site-wide stats and browse hub.

### Cited Findings
- June 2020 "New Series": series became "their own, complex entity, like works and authors are," replacing Common Knowledge strings. Works can be added from work pages or series pages. — [LibraryThing blog, 2020-06-03](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Ordering within a series: "by dragging and dropping, or by giving the series a default sort, such as by publication or title." Labels like "book one" are entered directly. — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Series "groups": every series has a "core" grouping, plus optional sections "for omnibus editions, short stories, or anything else," as on the Lord of the Rings page. Omnibus editions were auto-assigned to a separate group with about 95% accuracy. — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Series can be related to each other (for example, film adaptations), and there are separate "Publisher Series." — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Series navigation surfaces at three levels: "Your Books: Series," "Stats/Memes: Series in your Library," and "Zeitgeist: Series." A personal-library series view sits next to global series pages. — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/); example [member stats series page](https://www.librarything.com/stats/nathanielthomas/series)
- Complaint that motivated the redesign: the old system "made it tricky for users to look at a series and figure out what to read." — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Volume: members had added about 125,000 regular series and 30,000 publisher series by 2020. — [same](https://blog.librarything.com/2020/06/series-gets-a-revamp/)
- Common Knowledge is a "fielded wiki" (characters, series, awards, related movies, dedications, author info) shown on work and author pages. — [LibraryThing blog: Common Knowledge category](https://blog.librarything.com/category/common-knowledge/) (search-result summary)
- Users can customize up to 5 display styles (column sets) for their catalog. Collections come from a Collections drop-down. Ratings, collections and tags categorize works. — [LibraryThing quickstart](https://www.librarything.com:443/quickstart.php) (search-result summary)
- Zeitgeist is a site-wide statistics page (member, book, review and tag totals, top lists). — [Zeitgeist overview](https://librarything.com/zeitgeist)

### Inferences
- LibraryThing's series groups (core vs. omnibus/extras) are the clearest precedent here for separating reading-order books from collections and box sets on a series page.
- Two scopes for every entity: a global page (all members' data) and "in your library." A personal library manager could show "all books in series X, marking which you own."

### Gaps
- Author page contents in detail (works list grouping, sort) weren't verified because the wiki returned 403.
- Catalog search syntax and tag-browsing UI (tag cloud, tag pages) weren't verified.

## 4. BiblioCommons library catalogues

### Takeaway
BiblioCommons is search-first. A typed search dropdown (keyword, title, author, subject, series, publisher, genre, award) leads to grouped results, where all formats of a work appear as one entry. Facets in the left column do the narrowing. Series is a search type, not a browsable page.

### Cited Findings
- Search dropdown types include subject, series, publisher, genre and award; terms can be combined. — [IndyPL BiblioCommons guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/)
- Left-column facets: Available Now, Format, New at the Library, Titles I can (borrow / access online / use in library), Content, Audience, Topic, Author, Language, Published date. Ratings and Tags come from BiblioCommons' community data. — [IndyPL guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/)
- Keyword search is ranked by relevancy; author searches are not. — [IndyPL guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/)
- Series search results are listed by popularity; the Sort button can arrange them by series title. Searching "Magic Tree House # 4" returns that single volume. A title in several series sorts by the first series in its record. — [IndyPL guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/)
- Grouped search, where print, large type, ebook, eaudio and so on share one entry, is the default view. — [IndyPL guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/); KCLS reports 20 groups per page. — [KCLS news](https://kcls.org/news/catalog-search-results-have-increased-to-20-groups-on-each-page)
- "While you wait" shows similar books when all copies are out. This is a what-next suggestion tied to availability. — [IndyPL guide](https://weshare.indypl.org/bibliocommons/search-the-catalog/)
- Author search doesn't require last name first. — [BiblioCommons help FAQ](https://help.bibliocommons.com/045faq/030faq-searching/) (title only)

### Inferences
- The default sort of series search (popularity, not series number) is a known weakness: a reader looking for reading order has to re-sort.

### Gaps
- No BiblioCommons doc confirmed a "More by this author" or series carousel on title pages. Similar features exist in other vendors' catalogs (Sirsi, Polaris), but those are not BiblioCommons.

## 5. Desktop e-book readers: Readest, Koodo Reader, BookFusion, Thorium

### Takeaway
Readest (very active in late 2026) has the richest model: a View menu with "Group by…", "Sort by…" and a secondary "Then by…", drill-in group views with a breadcrumb back to "All," and series as a special group. Thorium and Koodo are flat lists: tags and search, no series or author grouping. BookFusion offers bookshelves and series, with tag/category/author/series filters you reach by clicking those fields on a book's details.

### Cited Findings
- Readest Library View menu has three nested sections: **Group by…**, **Sort by…**, **Then by…** (secondary sort). Group by starts expanded. — [readest#7747](https://github.com/readest/readest/issues/7747) (closed 2026-11-21)
- Readest groupings named in issues: Series (special-cased), Author, Status, Tag, Subject. Sorts named: Title (leading articles stripped), Date Read, Time Remaining, Published. Within a group, the secondary sort was applied before the primary for non-series groupings; series groups sort differently, presumably by series index. — [readest#7786](https://github.com/readest/readest/issues/7786)
- Readest grouped views are drill-in with a breadcrumb: "Returning to 'All' via breadcrumb from a nested group jumps scroll position" (a regression of #3357). — [readest#8104](https://github.com/readest/readest/issues/8104) (title)
- Back-navigation bugs out of group views: "Escape and Android back do not leave a grouped library view" — [readest#7771](https://github.com/readest/readest/issues/7771); "Android system Back exits Readest from a series view" — [readest#7773](https://github.com/readest/readest/issues/7773) (titles)
- Other Readest requests: "Reading Threads," a way to link companion books and series — [readest#3487](https://github.com/readest/readest/issues/3487); pinning books and groups to the home screen — [readest#4967](https://github.com/readest/readest/issues/4967); private book groups — [readest#8025](https://github.com/readest/readest/issues/8025); configurable library tabs — [readest#7908](https://github.com/readest/readest/issues/7908); Masonry layout — [readest#8264](https://github.com/readest/readest/issues/8264); Calibre content server as a library source — [readest#6481](https://github.com/readest/readest/issues/6481)
- Readest's App Store listing claims "rich library management," including OPDS and Calibre support. — [App Store](https://apps.apple.com/app/id6738622779)
- Thorium bookshelf: Table and Grid views (the choice is not remembered across restarts), keyword search, per-column filtering in Table, user tags set in the publication info dialog, alphanumeric column sorting. Columns include Format, Loan time, Progression and Last Read. No grouping: users ask for custom sections, and sorting by tag is the closest workaround. — [thorium-reader#2796](https://github.com/edrlab/thorium-reader/issues/2796) (open, 2025-02-14)
- Thorium complaint: library search was title-only and gave inconsistent partial-word results (2019). — [thorium-reader#594](https://github.com/edrlab/thorium-reader/issues/594) (title)
- Koodo Reader README lists Book list, List mode and Cover mode views; notes, highlights and export; library snapshots; password protection. No series or author grouping. — [koodo-reader README](https://github.com/koodo-reader/koodo-reader). An open request since 2022 asks to put a series in a folder. — [koodo#541](https://github.com/koodo-reader/koodo-reader/issues/541)
- BookFusion: books can be organized in virtual bookshelves or placed into Series. Version 1.36.0 lets users "filter by tag, category, author or series by clicking on each from the book details screen in the bookshelf." One older review says series aren't displayed. — [BookFusion App Store](https://apps.apple.com/app/id1141834096)

### Inferences
- Readest's breadcrumb-plus-Back bugs show that drill-in group views need Escape, Back and breadcrumb to agree on what "up" means.
- "Click a metadata field to filter by it" (BookFusion) is a cheap alternative to dedicated author and series pages.

### Gaps
- Issue bodies (full option lists) couldn't be read. Readest's exact Sort-by list may include more fields (for example Author, Date Added, Format).
- I didn't verify BookFusion's web app structure or Koodo's sidebar categories (believed to be Books, Favorites, Notes, Highlights, Trash, and shelves; unverified).

## 6. Jellyfin books library and Plex audiobooks (Prologue)

### Takeaway
Jellyfin's books support is folder-driven: Type, then optional Author, then a book folder, with OPF and ComicInfo metadata. Its docs don't describe series or author browsing. Prologue unifies Plex and Audiobookshelf libraries with collections, series and a reading list.

### Cited Findings
- Jellyfin: "Books should be organized by type (Audiobooks, Books, Comics), then optionally by Author," and "Each book should be in their own folder." Metadata comes from GoogleBooks, ComicVine and OpenLibrary, from embedded EPUB/audio tags, or from external `metadata.opf` / `ComicInfo.xml`. — [Jellyfin docs: Books](https://jellyfin.org/docs/general/server/media/books/)
- Jellyfin issues: sorting broke after 10.11.0 ([#15229](https://github.com/jellyfin/jellyfin/issues/15229)), audiobooks stopped showing in 10.11/12.0 ([#17827](https://github.com/jellyfin/jellyfin/issues/17827)), and folders slowed library loading in 10.11.0 ([#15141](https://github.com/jellyfin/jellyfin/issues/15141)) (titles only).
- Prologue: "Plex and Audiobookshelf in one library," "Collections and series," a "reading list for what's next," downloads, bookmarks with notes, stats and streaks. — [prologue.audio](https://prologue.audio)
- Prologue release notes and reviews mention "[Plex] Books not sorting correctly by author last name" and "Narrator being cleared after library refresh." One reviewer says collections need a manual refresh. — [Prologue App Store](https://apps.apple.com/gb/app/prologue/id1459223267) (search summary)

### Inferences
- Plex models audiobooks as music (author = artist, book = album). Prologue layers book concepts (series, reading list) on top. Author sort by last name depends on a separate sort-name field; the bug above shows it is fragile. The artist/album mapping is common community knowledge but was not verified here.

### Gaps
- I didn't verify Jellyfin's web client book browsing (whether it has Authors or Series tabs).
- Prologue's tab layout and its author and narrator pages weren't verified.
