# How e-book managers, self-hosted book servers and reading services structure navigation of a book collection

Research date: 2026-12-07. About 17 tool calls. Many search results came back as summaries rather than full pages, so where a claim rests on a forum post, a third-party client or a release note rather than official docs, that is noted. These products were **not researched at all** for lack of budget: Readest, Koodo Reader, BookFusion, Thorium, Jellyfin (books), Plex (audiobooks), Storyteller, LibraryThing, Open Library and BiblioCommons. See the Gaps sections.

## 1. Which products treat series as first-class with reading order, and how do they show series on an author page?

### Takeaway
Series get the most first-class treatment in the reading/catalogue services (Goodreads, Hardcover, Libby): each has a series page or list in reading order, with the current title marked. The library managers mostly treat series as a sort key, a grouping toggle or a Tag-browser category. Calibre and Kobo are examples. Self-hosted comic/manga servers (Kavita, Komga) take the series itself as the main unit of navigation.

### Cited Findings
**Goodreads**
- Series pages show a "primary works" count and a "total works" count (e.g. "55 primary works • 114 total works"). — [Goodreads series 51804](https://www.goodreads.com/series/51804)
- Only primary works of a series appear on the author's page. A book numbered 0.5 is not a primary work. — [Goodreads forum: show series on author's page](https://www.goodreads.com/topic/show/786594-show-series-on-author-s-page?page=1)
- For a series to be listed on an author page, at least the first two books must have that author as primary author. Series show only on the first-listed author's page, which causes complaints about co-written series. — [Goodreads forum: how do I get series to show on the author page](https://www.goodreads.com/topic/show/788004-how-do-i-get-series-to-show-on-the-author-page); [Goodreads forum: co-written series not showing](https://www.goodreads.com/topic/show/22184293-help-with-a-cowritten-book-series-that-is-not-showing-up-on-one-of-the-a?page=1)
- A series page has a "Series by [author]" header that links to that author's series list. — [Goodreads Librarians forum](https://www.goodreads.com/topic/show/788004-how-do-i-get-series-to-show-on-the-author-page)
- Volunteer librarians curate series and author linkage. Users who find a missing series entry are sent to librarians to fix it. — [Goodreads forum: series page author mismatch](https://www.goodreads.com/topic/show/23237867-series-page-author-mismatch?page=1)

**Hardcover**
- No official help-centre source was found. A community desktop client built on Hardcover's API describes a series page that lists books in reading order, each with cover, position, year, average rating and the user's shelf. — [hardcover-desktop PR #15](https://github.com/AliSayyah/hardcover-desktop/pull/15)
- The same client's author page has photo, birth/death years, book count, "You've read X of Y" and bio. — [hardcover-desktop PR #15](https://github.com/AliSayyah/hardcover-desktop/pull/15)
- A data scraper for Hardcover covers series reading order as a data field. — [Apify Hardcover scraper](https://apify.com/crawlerbros/hardcover-book-data-scraper/examples/hardcover-book-data-scrap-bestseller-series-reading-orde)

**Libby/OverDrive**
- A title's details screen has a series section further down. It lists the other books in reading order and stars the title you are viewing. — [Libby Help: Finding series information](https://help.libbyapp.com/en-us/6018.htm)
- The search filters include a "first in series" featured filter, so you can browse series starters. — [Libby Help](https://help.libbyapp.com/en-us/6018.htm)
- A library guide describes a "Sequence" filter group with "first in series" and a "standalone" option. — [Clermont County Library tips](https://www.clermontlibrary.org/post/become-a-libby-app-power-user-with-these-tips)

**Kindle (device and app)**
- "Group series" is a Library setting (Settings > Device options > Library tab > Group series) that stacks a series into one tile. — [Kindle User Guide 11th gen](https://d1ergij2b6wmg5.cloudfront.net/kug/kindle_11th/v1/en-US/html/kug.html)
- In the mobile app, a user reports it as a "group by series" toggle under the sort control. Another user said the toggle was missing on their iPad. — [Amazon Forum: group series](https://www.amazonforum.com/s/question/0D56Q0000A6k2NCSQY/how-do-i-group-my-series-in-my-kindle-library); [Amazon Forum: iPad](https://www.amazonforum.com/s/question/0D54P000087QXrwSAG/how-to-show-the-library-grouped-as-series-on-ipad)
- Group by series doesn't work when the library is sorted or viewed by Collections. — [Amazon Forum: stacking series](https://www.amazonforum.com/s/question/0D5at00000XBhZtCAL/stacking-series-on-kindle-app)
- Some users ask how to turn grouping off, which suggests it was enabled by default for some of them. — [Amazon Forum: turn off grouping](https://amazonforum.my.site.com/s/question/0D54P000086VZ2JSAW/how-do-i-turn-off-grouping-by-seriesauthor-feature)
- A third-party tool exists to enable series grouping where Amazon doesn't offer it. — [kindle-series-enabler](https://github.com/predakanga/kindle-series-enabler)

**Kobo**
- My Books sorts by Recent, Date Added, Title, Author, Series, File Size and File Type. A separate Authors view lists authors with book counts. — [Marius Masalar, Medium](https://mariusmasalar.medium.com/kobos-library-management-is-quite-different-these-days-403fab05cc62) (circa 2023; may be dated)
- A user complains that the Authors tab can't sort author → series → title. It only sorts by Last/First Name, Recent and Number of Books. — [MobileRead thread](https://www.mobileread.com/forums/showthread.php?t=351415)

**Calibre**
- Series is a top-level category in the Tag browser. Clicking it restricts the book list rather than opening a series page. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)

**Kavita**
- The series detail page has tabs, including "Related" for linked series (added v0.5.3) and "Storyline". — [Kavita v0.5.3 release](https://github.com/Kareadita/Kavita/releases/tag/v0.5.3)
- A later release added an activity tab showing the user's reading sessions for the series. — [Kavita releases](https://github.com/Kareadita/Kavita/releases)

**Audiobookshelf**
- Series and authors are filter groups in the API (books only) and are addressed by ID. — [Audiobookshelf API reference](https://api.audiobookshelf.org/); [DeepWiki ABS API docs](https://deepwiki.com/audiobookshelf/audiobookshelf-api-docs/3.3-libraries-and-collections)
- Users complain that a library sorted by author falls back to a secondary sort by title, so books in a series appear out of order. A maintainer confirmed users can't set a secondary sort. — [ABS discussion #4932](https://github.com/advplyr/audiobookshelf/discussions/4932)

### Inferences
- Two models emerge:
  - **Series as a place** (Goodreads, Hardcover, Libby, Kavita/Komga): a dedicated page or list in reading order, with the current book highlighted.
  - **Series as a grouping or filter** (Calibre, Kindle, Kobo, Apple Books collections): stacking or sorting in the main grid.
- Users of the second model complain about ordering (Kobo, Audiobookshelf).
- Goodreads' "primary works" rule (whole-numbered entries only) is a concrete precedent for separating novellas and 0.5 entries from the main reading order. Its first-author-only rule is a precedent to avoid, because co-written series go missing.

### Gaps
- No official Hardcover help-centre page was found. Hardcover series and author page details come from a community client, not first-hand.
- Not verified:
  - whether Apple Books has a built-in Series view on iOS/macOS 2025–26
  - how the StoryGraph series page looks
  - the Komga series page layout
  - the Audiobookshelf web author page layout

## 2. How do author pages handle the split between series and standalone books, and "all books"?

### Takeaway
The evidence is thin. Goodreads splits author pages into a series list (primary works only) and a book list. Kavita's person page shows "works across Kavita" plus up to 20 individual chapters/issues. Kobo's Authors view is a list of authors with counts that drills down to a sortable book list. Libby offers a "standalone" filter.

### Cited Findings
- **Goodreads:** author pages list series (primary works only, first-listed author only) separately from books. — [Goodreads forum](https://www.goodreads.com/topic/show/786594-show-series-on-author-s-page?page=1)
- **Kavita v0.8.4:**
  - Release note: "Clicking on any person in Kavita will now open their dedicated page which showcases their different works."
  - Release note: "Ability to see individual chapters/issues (limited to 20) a person has."
  - The release added person images and a page that browses all Writers and Artists.
  - Source: [Kavita v0.8.4 discussion #3394](https://github.com/Kareadita/Kavita/discussions/3394)
- **Kavita v0.8.7** added a "Browse People" page with filtering and sorting. — [Kavita v0.8.7 discussion #3894](https://github.com/Kareadita/Kavita/discussions/3894)
- **Hardcover:** the author page shows "You've read X of Y" progress across the author's works (community client). — [hardcover-desktop PR #15](https://github.com/AliSayyah/hardcover-desktop/pull/15)
- **Kobo:** within an author's list you can sort by recent, date added, title, author, series, file size or file type. — [MobileRead thread](https://www.mobileread.com/forums/showthread.php?t=351415)
- **Audiobookshelf clients:**
  - An Apple client plans an author detail view with bio plus the author's books, fetched through the `authors.<id>` filter. — [audiobookshelf-apple issue #64](https://github.com/djensenius/audiobookshelf-apple/issues/64)
  - SoundLeaf has no author/series/narrator filter: "Open an author, narrator or series to see their books instead." — [SoundLeaf docs](https://soundleafapp.com/docs/library-browsing/)
- **Libby:** "standalone" exists as a filter option alongside "first in series". — [Clermont County Library](https://www.clermontlibrary.org/post/become-a-libby-app-power-user-with-these-tips)

### Inferences
- Wherever author pages exist, the pattern is: header (photo, bio, progress) → series section → other or all books. Hardcover's "read X of Y" doubles as a what-to-read-next cue.
- SoundLeaf shows that some designers deliberately make an author a destination rather than a filter.

### Gaps
- No primary source describes exactly how Goodreads, StoryGraph, Hardcover, Apple Books or Open Library order "standalones" against "all books" on an author page today.
- The Open Library author page (works list, sort options) was not researched.

## 3. Entry points: sidebar, tabs, or home/discover page? Filter, sort and search

### Takeaway
- Desktop managers use a sidebar (Apple Books on Mac lists collections under Library; Calibre has the Tag browser).
- Mobile apps use bottom tabs plus a Library tab with sort and filter controls (Apple Books iOS, Kindle, Kobo).
- Self-hosted servers use a side nav plus a dashboard (Kavita).
- Catalogue services lead with home/browse pages built on rich facets (StoryGraph: mood/pace/genre/length/year).
- Calibre has the richest search syntax. The others mostly offer facet filters.

### Cited Findings
**Calibre**
- The Tag browser is a side panel of categories: Authors, Series, Tags, Publishers, custom columns, user categories and saved searches. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Clicking an item cycles: restrict to matching books → show books that don't match → clear. Ctrl/Shift-click combines items. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Hierarchical categories are possible for text fields once set up in Preferences. The Tag browser sorts by name, average rating or popularity, and has a find box. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Virtual libraries "partition your large collection of books into smaller, manageable chunks" and can be searched as `vl:Name`. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Saved searches appear in the Tag browser and reuse "any arbitrarily complex search" with one click. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Search syntax:
  - Terms take the form `field:value`, combined with `and`/`or`/`not` and parentheses.
  - Prefixes set the match kind: `=` exact, `~` regex, `^` character variants.
  - Values with spaces are quoted: `title:"The Ring"`.
  - Source: [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Sorting is by column header, with multi-column sub-sort. A cover grid is an alternative layout. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- The GUI page describes no back/forward history or location indicator. — [Calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)

**Apple Books**
- On Mac, the sidebar lists collections under Library. Defaults include All, Want to Read and Finished, plus per-type collections, and users can create their own (e.g. per author or genre). — [Apple: Organize with collections (Mac)](https://support.apple.com/guide/books/organize-with-collections-ibks33867842/mac)
- On Mac, sort options are Most Recent, Title and Sort Manually, set from the More button or View menu. — [Apple: Sort your books (Mac)](https://support.apple.com/guide/books/sort-your-books-and-audiobooks-ibks4b6d6f7a/mac)
- On iPhone, the Library tab shows books, audiobooks, series, samples and PDFs. A Collections button opens collections. Sort options are Recent, Title, Author and Manual. — [Apple: Organize books on iPhone](https://support.apple.com/en-ca/guide/iphone/iphab219b91/ios) (summarised from search; full article body not retrieved)
- Built-in Authors, Genres or Series sidebar sections were not confirmed in any source found.

**Kindle**
- Filters by read state and by collection. Collections sort by Title, Most Recent or Author. — [Kindle User Guide](https://d1ergij2b6wmg5.cloudfront.net/kug/kindle_11th/v1/en-US/html/kug.html)

**Kobo**
- My Books filters: Reading, Unread, Finished, Purchased, Previews, Imported, Downloaded. — [Medium article](https://mariusmasalar.medium.com/kobos-library-management-is-quite-different-these-days-403fab05cc62)

**Kavita**
- Has a main side nav, smart filters (as of v0.8.4 they open in the same window, with open-in-new-tab still available), and a page that browses all writers and artists. — [Kavita v0.8.4](https://github.com/Kareadita/Kavita/discussions/3394)
- v0.8.7 added Browse by Genre/Tag. — [Kavita v0.8.7](https://github.com/Kareadita/Kavita/discussions/3894)

**Komga**
- The web UI has a filter drawer with simple and advanced filters, including author-role filters. Filters and sort are combined into one series/book search request. — [DeepWiki: Komga search & filtering UI](https://deepwiki.com/gotson/komga/5.7-search-and-filtering-ui) (AI-generated summary of source; secondary)

**Calibre-Web**
- The README lists "Advanced search and filtering options", "Custom book collection (shelves) creation", an OPDS feed, and per-user content hiding by category or custom column. — [calibre-web README](https://github.com/janeczku/calibre-web)
- The official site says you can filter by title, author, tag, format or custom column. — [calibre-web.com](https://www.calibre-web.com/)
- A fork has dedicated Authors/Series/Tags browse pages. — [zemiak/calibre-web](https://github.com/zemiak/calibre-web)
- The upstream sidebar entries were not verified first-hand.

**BookLore**
- "Magic Shelves" (v0.35.0) are dynamic, rule-based smart collections, e.g. "Unread Sci-Fi from the 80s". — [BookLore v0.35.0 release](https://opencollective.com/booklore/updates/release-v0-35-0-introducing-magic-shelves-dynamic-rule-based-smart-collections)
- Libraries and shelves are the main organising units. — [Medevel review](https://medevel.com/booklore/)
- Grimmory is a community fork. — [grimmory](https://github.com/grimmory-tools/grimmory)

**StoryGraph**
- The browse page filters by 14 moods, pace (slow/medium/fast), fiction/nonfiction and genre. Explore adds page count, publication year, tags and "hide owned / on TBR". — [StoryGraph browse](https://app.thestorygraph.com/browse); [This Splendid Shambles review (2026 update)](https://thissplendidshambles.com/the-storygraph-full-review/)

**Libby**
- Search has a filter dialog with grouped facets (e.g. Sequence → first in series). Loans and tags each have their own sort and filter. — [Libby Help](https://help.libbyapp.com/en-us/6018.htm); [Sorting/filtering loans](https://help.libbyapp.com/en-us/6096.htm); [Sorting/filtering tags](https://help.libbyapp.com/en-us/6154.htm)

### Inferences
- Calibre's Tag browser is the strongest precedent for "every category is a browsable list with counts", but clicking an item filters; it never navigates to a page. Kavita moved the other way (v0.8.4) by making people into dedicated pages.
- Smart or saved filters recur everywhere: Calibre saved searches and virtual libraries, Kavita smart filters, Komga, BookLore Magic Shelves.

### Gaps
- No source found on search suggestions or autocomplete in any product, Calibre included (the GUI page doesn't mention it).
- The Apple Books iPhone article body was not retrieved. The menu names come from search summaries.

## 4. Genres vs user tags/shelves

### Takeaway
- Catalogue services separate community or canonical genres from personal organisation:
  - Hardcover: user-generated ranked genres, plus moods, content warnings and custom tags, plus lists.
  - StoryGraph: moods and pace as first-class facets.
  - Goodreads: the menu offers Genres and Lists.
- Library managers mostly collapse everything into tags or collections: Calibre tags plus user categories, Apple Books collections, Kindle collections, Calibre-Web and BookLore shelves.

### Cited Findings
- **Hardcover** has flat, ranked genres per book plus content-warning, mood and custom tags, and supports lists. Its discovery features include books by genre, by mood and by tag. — [Hardcover blog: Goodreads vs Hardcover](https://hardcover.app/blog/goodreads-vs-hardcover)
- **Hardcover's** genre tag system is user-generated. — [DEV: Hardcover API quick reference](https://dev.to/emma/fun-with-hardcovers-book-api-a-quick-reference-17h)
- **Hardcover community client** has a tag's own page and shows genres, moods and content warnings as grouped chips. — [hardcover-desktop PR #103](https://github.com/AliSayyah/hardcover-desktop/pull/103)
- **StoryGraph:** moods and pace are filters on browse. — [StoryGraph browse](https://app.thestorygraph.com/browse)
- **Goodreads:** the site navigation has Browse → Genres, Lists, Explore. — [Goodreads page navigation (search result)](https://www.goodreads.com/user_status/show/1125513628)
- **Goodreads:** librarians suggest a Goodreads "list" instead of a series for co-authored groupings that don't meet series standards. — [Goodreads forum](https://www.goodreads.com/topic/show/19030219-series-with-multiple-authors)
- **Apple Books:** organising by author or genre is done by user-made collections. — [Apple: Organize with collections](https://support.apple.com/guide/books/organize-with-collections-ibks33867842/mac)
- **Calibre:** tags, custom columns and user categories (with sub-categories) are all Tag-browser categories. Hierarchy is available for text categories. — [Calibre manual](https://manual.calibre-ebook.com/gui.html)

### Gaps
- No primary Goodreads help page confirming that genre pages are derived from users' shelf names (a widely known claim, not verified here).
- No StoryGraph help-centre page on how its genres are assigned.

## 5. "Where am I" and going back

### Takeaway
Almost no first-hand evidence was found. None of the sources retrieved document breadcrumbs or history in these products. The only small signals:
- Kavita changed smart filters to open in the same window, which affects the back stack.
- Libby stars the current book in its series list.
- Goodreads links a series page's "Series by [author]" header up to the author.
- Shelfmark gives each library tab its own URL.

### Cited Findings
- **Kavita:** "Changed the smart filters page to open in the same window (but still available to open in new tab)." — [Kavita v0.8.4](https://github.com/Kareadita/Kavita/discussions/3394)
- **Libby:** the title you're viewing is starred in its series list. — [Libby Help](https://help.libbyapp.com/en-us/6018.htm)
- **Goodreads:** the "Series by [author]" header on a series page links up to the author. — [Goodreads forum](https://www.goodreads.com/topic/show/788004-how-do-i-get-series-to-show-on-the-author-page)
- **Shelfmark** (a third-party ABS library browser) gives its Authors and Series tabs their own addresses, e.g. `/library/authors/<name>`. — [shelfmark PR #12](https://github.com/mikaeltarquin/shelfmark/pull/12)
- **Calibre** documents no navigation history. A filter applied from the Tag browser is the only "where am I" state. — [Calibre manual](https://manual.calibre-ebook.com/gui.html)

### Inferences
- Web-based servers rely on URLs and browser back. Native apps rely on platform back or navigation-stack headers. No sourced product uses explicit breadcrumbs.

### Gaps
- Not verified: breadcrumbs or header titles in Calibre-Web, Komga, Audiobookshelf, Kavita, Hardcover or StoryGraph; Apple Books' back behaviour.
- No user complaints about getting lost were found in the time available.

## Coverage gaps (products not researched)
- Readest, Koodo Reader, BookFusion, Thorium Reader, Jellyfin books, Plex audiobooks, Storyteller, LibraryThing (series pages, tag clouds, collections), Open Library (author works list) and BiblioCommons (faceted catalogue with series facets): **no data collected**. Follow-up searches are needed.
- Kobo desktop and BookLore author/series pages: not verified.
