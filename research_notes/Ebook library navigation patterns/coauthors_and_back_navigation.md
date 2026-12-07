# Co-authored books on author pages, and Back vs Up navigation

Researched 2026-12-07. Sources were fetched or seen in search results that day. Several product questions (Apple Books, Letterboxd, Amazon byline display text) had no official documentation I could reach; those are listed under Gaps rather than filled in from memory.

## A. How do library and store apps show books with several authors or contributor roles, and does a co-authored book appear on each author's page?

### Takeaway
Every system with sources treats a book's authors as a list of separate people, so a co-authored book appears under each person. No official source I found describes a separate "collaborations" or "written with" section. Role labels (Editor, Illustrator, Penciller) come from the contributor type. Kavita (v0.8.4) and Amazon give each contributor a person or author page. Calibre's authors field is a list split on "&", and its Tag browser filters by one author at a time. Publishing practice uses "with" for a ghostwriter or junior co-writer and "and" (or "&") for equal co-authors. That is industry convention, not a Chicago Manual of Style rule I could cite.

### Cited Findings
**Amazon / KDP / Author Central**
- In KDP, co-authors go in the Contributors section with the contributor type set to "Author". The primary author appears first on the detail page, and the other names follow in the order entered. Contributors are "people involved in creating your book, such as editors, illustrators". An ebook can list up to 10 contributors. The primary author field can't be changed after publication. — [KDP Help: contributors](https://kdp.amazon.com/en_US/help/topic/G200644310) (seen in search results, not fetched)
- Author Central: "Even contributors such as illustrators and editors can sign up if they are listed by the author as contributors to a published book." "your author name under the title of your book can be linked to your author page created on Author Central." — via search results summarising [KDP Help](https://kdp.amazon.com/en_US/help/topic/G2BWJN2BY98T5PV2) and [author.amazon.com](https://author.amazon.com)
- I found no official page giving the exact "Name (Author), Name (Editor)" byline format. The format is visible on the live store, but this research did not verify it from a source.

**Calibre**
- Authors are split on "&": "The same thing happens for authors, but using a different character for the cut, a & (ampersand) instead of a comma." For example, `Blogs, Joe&Posts, Susan` becomes two authors. "The tags and authors fields have special treatment, because both of these fields can hold more than one item." — [calibre manual: template language](https://manual.calibre-ebook.com/template_lang.html)
- Author sort: the button next to author sort fills it in "using the sort values stored with each author". "Use the Manage authors dialog to see and change the authors' sort values." "The author sort box will be red if the author sort value differs from what calibre thinks it should be." — [calibre manual: metadata](https://manual.calibre-ebook.com/metadata.html)
- Tag browser: the "Manage authors dialog allows you to rename authors and control how their names are sorted." Clicking an author in the Tag browser limits the book list to that author's books. A second click shows books *not* by that author, and a third click clears the filter. Popularity sort counts "the number of books with an item in your library", so a co-authored book counts once for each of its authors. In Book details, author names are links that open Wikipedia by default; right-clicking a name offers "Manage this author". — [calibre manual: GUI](https://manual.calibre-ebook.com/gui.html)
- Metadata download and import split author strings on "&", "and" and "with" using the `authors_split_regex` tweak (default `(?i),?\s+(and|with)\s+`). A calibre developer said "& is a hardcoded separator." Users who removed "and" from the regex found corporate names such as "Better Homes and Gardens" sorting oddly. — [MobileRead forum threads](https://www.mobileread.com/forums/showthread.php?p=2761014) (forum anecdotes, not official docs)
- Calibre's split regex removes the word "with", so the "with" relationship is lost and both people become ordinary authors. (Inference from the regex above.)

**Kavita (v0.8.4)**
- "Clicking on any person in Kavita will now open their dedicated page which showcases their different works." "Added a new page for all People within Kavita." A person page can show "individual chapters/issues (limited to 20) a person has". "Added the ability to browse all Writers and Artists (cover artist) in one page. This should help book users that like to browse by author." "People are now entity based which allows for a richer experience." — [Kavita v0.8.4 release notes](https://github.com/Kareadita/Kavita/releases/tag/v0.8.4). The release page shows "23 Nov" with no year; v0.8.4 is believed to date from November 2024, which I did not verify.
- The release notes mention only Writers and Artists (cover artist). They do not list penciller, editor, translator or other roles. My searches did not find Kavita's full role list.

**Libby / OverDrive**
- In Libby you can search for "title names, authors, narrators, or subjects", and autocomplete suggests "titles, authors, narrators, and series". — [Libby Help: searching and browsing](https://help.libbyapp.com/categories/searching-and-browsing-for-titles.htm)
- According to Libby's own blog, tapping an author's name runs a search for their books rather than opening a curated author page. — [Libby Life, 2025-03-06](https://www.libbylife.com/blog/2025-03-06-search-like-a-pro-expert-tips-for-finding-your-next-read-in-the-libby-app)
- OverDrive's website has one "creators" page per person (for example `overdrive.com/creators/569979/lily-rabe`), and narrators get them too. So authors and narrators share one person model. — [OverDrive creator page](https://www.overdrive.com/creators/569979/lily-rabe) (inferred from the URL structure in search results)

**Apple Books**
- Apple's official guide only says to tap Search and look for a title or author. — [iPhone User Guide](https://support.apple.com/en-asia/guide/iphone/iphab21972d/14.0/ios)
- A third-party design study says that when you visit an author page, "only a horizontal scroll view of books and audiobooks, respectively, is available". This is a concept piece, not Apple documentation. — [Behance: Apple Books Author Page](https://www.behance.net/gallery/158851767/Apple-Books-Author-Page)

**Letterboxd**
- I found no official Letterboxd documentation on person pages. Third-party sources show Cast and Crew sections, with one filmography per role (actor, director, writer). — [anysite Letterboxd API docs](https://docs.anysite.io/api-reference/letterboxd/letterboxdcontributors.md) (third party)

**Publishing "with" vs "and"**
- Ghostwriter credit: "a common method is to put the client/author's name on a book cover as the main byline (by [author's name]) and then to put the ghostwriter's name underneath it (with [ghostwriter's name])". Ghostwriters are often uncredited, or credited as "contributor" or "research assistant". — [Wikipedia: Ghostwriter](https://en.wikipedia.org/wiki/Ghostwriter)
- From the Chicago Manual of Style Q&A: "If you drafted the piece and it was printed more or less intact after editing, even substantive editing, you should have the byline." — [CMOS Q&A, Manuscript Preparation](https://www.chicagomanualofstyle.org/qanda/data/faq/topics/ManuscriptPreparation/faq0068.html) (seen in search results)
- CMOS 14.89 uses "with the assistance of" credits in bibliography entries. That is a citation convention, not a byline rule. — [Zotero forum quoting CMOS](https://forums.zotero.org/discussion/comment/140807/)

### Inferences
- The common pattern across Kavita, Amazon, Calibre and OverDrive: a book lists people, and each person (with a role) has one page or filter that includes every book they are credited on. A co-authored book therefore appears on every co-author's page. None of the sources describes a separate "Collaborations" section, so adding one would be new rather than a convention.
- Calibre data has no roles, only an ordered list of authors. "with" is already gone by the time it reaches the authors field. An app built on Calibre libraries can show "A & B" or "A and B", but cannot tell a co-writer from a ghostwriter without extra metadata.
- Role labels in the "Name (Role)" style (Amazon) or role-grouped sections (Kavita, Letterboxd) are how these products tell contributor types apart. For books with only authors, a plain "A and B" byline matches publishing convention.

### Gaps
- The exact Amazon byline format and how Amazon author pages list co-authored books: no official source reached.
- How Apple Books' current author page treats co-authored books: no Apple documentation found.
- Kavita's full role list (penciller, editor, translator and others) and how a person page groups by role: not confirmed from the wiki or source code.
- Letterboxd person pages: official site not fetched; only third-party descriptions.
- A Chicago Manual of Style rule on "with" vs "and" in bylines: not found. Only industry practice (Wikipedia) and a CMOS Q&A on who gets the byline.

## B. How do users use Back, and how does Back (history) differ from Up (hierarchy)?

### Takeaway
Back has long been one of the most used navigation actions. Nielsen (1999) called it "the second-most-used navigation feature", though usage studies show its share falling over time. Users expect Back to return to what they *perceived* as the previous page (Baymard). Android's guidance defined Up as hierarchical and Back as chronological. Current Android docs say they "behave identically" within an app's task, and the difference only shows on deep links and app exit. NN/g separates hierarchy (breadcrumbs) from history (Back). Baymard recommends adding a history-based "Back to results" link next to hierarchy breadcrumbs. Information scent argues for labels that name the destination.

### Cited Findings
**Back usage**
- Nielsen called the Back button "the lifeline of the web user and the second-most-used navigation feature (after following hypertext links)." — [NN/g, "The Top Ten New Mistakes of Web Design" / 1999 mistakes, May 29, 1999](https://www.nngroup.com/articles/the-top-ten-web-design-mistakes-of-1999/)
- Back's share of navigation actions has fallen across studies: about 41% (Catledge & Pitkow), about 30% (Tauscher & Greenberg), and a median of 7.1% in a later study. Bookmarks were used for under 3% of revisits and history for under 1%. — figures from a secondary page summarising academic studies ([corpora.tika.apache.org document](https://corpora.tika.apache.org/base/docs/govdocs1/113/113645.html)); I did not verify them against the original papers.
- NN/g's "user control and freedom" heuristic covers emergency exits such as Back. — [NN/g: User Control and Freedom](https://www.nngroup.com/articles/user-control-and-freedom/) (not fetched)

**Users' mental model of Back (Baymard, July 20, 2020)**
- "59% of e-commerce sites" fail at least one of four core Back expectations. 37% handle overlays wrongly and 27% handle filtering and sorting wrongly.
- Users expect Back to return to what they "perceived" as their previous page, which may not be the previous URL. A view that looks different enough, or feels like a new page conceptually, counts as a new page. Overlays, filter and sort changes, accordion checkout steps, and the user's position in a product list all fall in this category. Breaking these expectations caused abandonment in testing. On mobile, users rely more on Back to close overlays.
- The fix: use `history.pushState()` for any view users will see as a new page. — [Baymard: Back button expectations](https://baymard.com/blog/back-button-expectations)

**History vs hierarchy on the web**
- NN/g: breadcrumbs "are not intended to show the history of pages traversed during a session on the site (a la a browser's native Back button); they are intended to show the hierarchical structure of the site." History trails are "basically useless" because they duplicate Back. — [NN/g: Breadcrumbs](https://www.nngroup.com/articles/breadcrumbs/) (seen in search results)
- Baymard: hierarchy-based breadcrumbs lose state, because "any previously applied filters and sorting options are lost when the user navigates back using a hierarchy-based breadcrumb". Baymard recommends hierarchy breadcrumbs plus a history-based "Back to results" link. In Baymard's example, Nordstrom's "Back to results" "allows the user to return to the product list with all previous filtering and sorting settings intact." 68% of 50 major e-commerce sites had sub-par breadcrumbs. — [Baymard: E-commerce breadcrumbs](https://baymard.com/blog/ecommerce-breadcrumbs) (seen in search results)

**Android Up vs Back**
- Older Android design guidance (archived 2016): "The Up button is used to navigate within an app based on the hierarchical relationships between screens." Back "is generally based on the temporal relationships between screens, rather than the app's hierarchy." Back "can return the user to the Home screen, or even to a different app". When a user moves between related detail screens, "Up should continue to bypass these related screens and navigate to the most recently viewed container screen." For screens with several entry points (such as Settings), "the Up button should choose to return to the referring screen, behaving identically to Back." — [Archived Android design: Navigation with Back and Up](https://webarchive.library.unt.edu/web/20160706165613mp_/https://developer.android.com/design/patterns/navigation.html)
- Current principles, under the heading "Up and Back are identical within your app's task": "Within your app's task, the Up and Back buttons behave identically." "The Up button never exits your app." On a deep link, "Up transitions users back to your app's task and through a simulated back stack... The Back button, however, does take you back to the other app." A synthetic back stack "must be realistic. It should match a back stack that could have been achieved by organically navigating through the app." — [Android: Principles of navigation](https://developer.android.com/guide/navigation/principles)
- Predictive back (Android 13+) lets users preview where a back gesture will go. — [Android: Predictive back design](https://developer.android.com/design/ui/mobile/guides/patterns/predictive-back)

**Information scent (NN/g, Raluca Budiu, February 2, 2020)**
- Information scent is "the user's imperfect estimate of the value that the source will deliver". The link label is "Perhaps the most important component of the information scent". It "is supposed to be a succinct yet accurate description of what the page is about." Vague labels ("More", "Learn more") give users little to go on. "link names should be clear and self-explanatory". — [NN/g: Information Scent](https://www.nngroup.com/articles/information-scent/)

### Inferences
- Android moved from "Up differs from Back" (2012–2016) to "identical within your app's task". I found no official statement explaining why, but this looks like a de-emphasis: the two now differ only on deep links and app exit. Treat this as inference.
- Users' mental model of Back is "undo my last perceived move", not "go to the parent". A Back control that jumps up the hierarchy (for example from Book to the Author list when the user came from Search) would break Baymard's "perceived previous page" expectation. A labelled history link such as "Back to <origin>" gives better information scent than a bare "Back" or a hierarchy jump, and it keeps the state of the previous view (filters, scroll position).
- To show both history and hierarchy, the web pattern (Baymard) is breadcrumbs or Up for hierarchy plus a separate, labelled "Back to results" link for history. A single control should not try to do both.

### Gaps
- Apple's guidance on Back in macOS apps (Finder, Music, System Settings back/forward chevrons, unlabelled): the Apple Human Interface Guidelines pages did not render. Findings from memory are left out.
- An official reason for Android de-emphasising Up: not found.
- NN/g articles specifically on "Back to results" or "Back to search": not found. The pattern is sourced to Baymard.
- The original papers behind the Back-usage percentages were not verified.
