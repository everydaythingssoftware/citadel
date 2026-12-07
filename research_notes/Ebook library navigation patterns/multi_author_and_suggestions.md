# Multiple creators, entity-page grouping and "what next" suggestions

Research date: 2026-12-07. Hardcover documentation was read from its public source repository (`hardcoverapp/hardcover-docs`, last commit 2026-12-04), which publishes docs.hardcover.app. The web pages themselves sit behind a Cloudflare challenge. Citations give the published docs.hardcover.app URL and the GitHub source.

## Q1. How book products present multiple creators and roles (Goodreads, Hardcover, StoryGraph, Open Library, LibraryThing, Amazon, Apple Books, Libby)

### Takeaway
The book services I could verify all use the same model: one ordered list of people per book, each with a role. "Author" is the default role and shows no label. Other roles (Editor, Translator, Narrator, Illustrator) are shown as labels, and a per-role or per-row setting decides which names appear in the short byline. Author order follows the cover or title page. Co-authored books appear on every credited author's page. Hardcover keeps roles on the link row rather than on the person.

### Cited Findings
**Hardcover (most detailed public model)**
- A Contribution is "the relationship between an author and a book or edition, along with the specific role the author played", covering writing, illustration, translation, editing and more. — [Hardcover docs: Contributions](https://docs.hardcover.app/api/graphql/schemas/contributions/) ([source](https://github.com/hardcoverapp/hardcover-docs/blob/main/src/content/docs/api/GraphQL/Schemas/Contributions.mdx))
- The listed contribution types are Author, Illustrator, Translator, Editor, Narrator, Foreword, Afterword and Cover Artist. — same source
- Librarian standards say that the default `Author` role with no specialization "will display as the contributor's name/s without an explicit role label". Other roles are shown with a label. Specializations display as `Author • Lead`, `Editor • Artistic`, `Translator • Preface`. — [Hardcover Contributor Standards](https://docs.hardcover.app/librarians/standards/contributorstandards/) ([source](https://github.com/hardcoverapp/hardcover-docs/blob/main/src/content/docs/librarians/Standards/ContributorStandards.mdx))
- "Primary / starred" roles (for example Author, Translator, Writer) "display by default within compact contributor displays such as short book-page info, search results, and list displays". Each row also has a display setting with three values: Default, Display, or Don't display. The guide's anthology example records the story authors as `Author` set to not display, and the collection editor as `Editor` set to display, "without changing the underlying contribution roles". — same source
- Order: "For an edition with multiple distinct people credited under the `Author` base role, row order determines their position… keep authors in the order shown on the edition cover or title page." Other visible roles are sorted with primary roles first, then alphabetically. — same source
- When a work has many separately credited authors, each is listed as `Author`. Having several authors "does not itself require the use of `Co-Author` or `Contributing Author`." A stand-in profile named "Various" is used when the individual authors can't be entered. — same source
- Contributions are mainly edited per edition, because different editions may credit different translators, narrators or illustrators. — same source
- Pen names: a pseudonym gets its own author entry linked with "Alias of" (examples include Stephen King / Richard Bachman and Nora Roberts / J.D. Robb). The docs say Hardcover "supports one alias per author entry". — [Hardcover Author Standards](https://docs.hardcover.app/librarians/standards/authorstandards/) ([source](https://github.com/hardcoverapp/hardcover-docs/blob/main/src/content/docs/librarians/Standards/AuthorStandards.mdx))

**Goodreads**
- Translated editions and audiobooks: the original author goes in the author field. Translators and narrators are added with "Add Author" then "Add Role". When there is no primary author, the editor goes in the author field with the role "Editor". Editors of single-author fiction are not listed. Authors are listed in cover order. — [Goodreads Librarian Manual: Author names and profiles](https://help.goodreads.com/s/article/Librarian-Manual-Author-names-and-profiles) (search snippet; the page failed to render when fetched) and [Goodreads Librarians Group: author field entries](https://www.goodreads.com/topic/show/1019145-author-field-entries)

**LibraryThing**
- LibraryThing has two tiers, "main author" and "secondary author". "Generally speaking, co-author or co-editor status falls under the 'main author' setting, while most other roles would count as 'secondary author'." Photography books are one exception. — [LibraryThing blog, 2011](https://blog.librarything.com/2011/11/big-other-authors-changes/)
- Preset roles (Editor, Translator, Photographer, …) were based on Amazon's presets, and all roles are editable. — [LibraryThing blog, 2007](https://blog.librarything.com/?p=485)
- In feeds, the "main author" is the first primary author, or the first secondary author if there is no primary author. — [LibraryThing author feeds](https://www.librarything.com/services/feeds/authors)
- Known problem: series editors are often listed as secondary authors on many editions, so they can dominate an author page. — [LibraryThing Talk: Practice with series editors](https://www.librarything.fr/topic/300181)

**Open Library**
- A Work's `authors` is an array of `author_role` objects: `{type: /type/author_role, author: {key}, role?: string, as?: string}`. `as` holds the name as credited. — [openlibrary-client work schema](https://github.com/internetarchive/openlibrary-client/blob/master/olclient/schemata/work.schema.json)
- Editions have `authors` (keys), a free-text `by_statement`, and `contributions` (an array of strings). — [openlibrary-client edition schema](https://github.com/internetarchive/openlibrary-client/blob/master/olclient/schemata/edition.schema.json)
- A live record checked: `/works/OL45804W.json` has `authors: [{author:{key}, type:{key:"/type/author_role"}}]` with no role. — [openlibrary.org/works/OL45804W.json](https://openlibrary.org/works/OL45804W.json)
- `/authors/{id}/works.json` lists an author's works, 50 by default, with `limit` and `offset` for paging. Search results carry an `author_key` array per work. — [Open Library Authors API](https://openlibrary.org/dev/docs/api/authors), [Search API](https://openlibrary.org/dev/docs/api/search)

**StoryGraph**
- StoryGraph has no proper author pages yet. The "author pages" roadmap item has been open since 2022. In Jan 2025 the founder wrote "It's essential and it sucks that no work has been done on this yet", and in Apr 2026 the item was set to "Medium-term". Users ask to separate primary works from contributions such as forewords. — [StoryGraph roadmap: author pages](https://roadmap.thestorygraph.com/requests-ideas/posts/author-pages)

**Comic and manga servers**
- Komga books have an Authors tab that "includes metadata such as writers, pencillers, inkers, and more", and these values can be used for filtering and sorting. — [Komga docs: edit metadata](https://komga.org/docs/guides/edit-metadata/)

### Inferences
- Two practices are shared across all of these services. Roles live on the book–person link, not on the person. "Author" is the unlabelled default, and every other role is labelled. Calibre has no role field, so a Citadel design could treat every Calibre author as role Author and add roles later as an optional overlay (a Citadel-side table or a Calibre custom column) without changing the default display.
- Hardcover's display setting separates the role from whether the name appears in the byline. That is useful for anthologies in Calibre libraries, where the "authors" list often contains many contributors.

### Gaps
- I found no official documentation for Amazon author pages, Apple Books author pages or Libby on co-author labelling ("with X" vs "and X"). I did not verify these by inspection, and Goodreads help pages failed to render.
- I did not research Wikidata (P50 author, P655 translator, P98 editor) or BIBFRAME/MARC relator roles, so these have no citations.
- No primary source states whether Goodreads, Hardcover or Apple Books label co-authored books with "with X" on an author's page.

## Q2. Music and film analogues: Appears On, Featuring, credits, and how collaborations are modelled

### Takeaway
Music services separate an artist's own releases from releases they "Appear On", and MusicBrainz models a collaboration as an ordered credit of individual artists joined by phrases. A collaboration gets its own artist entry only when it is a distinct named project. Discogs adds role-indexed sections such as Remixes to the artist page.

### Cited Findings
- MusicBrainz artist credits "consist of artists, with (optionally) their names as credited in the specific release, track, etc., and join phrases between them". The credit's name "is the result of combining all artists' credited name and join phrases". Artist credits should be used "to indicate collaborations when possible". Examples given are "Bert Jansch & John Renbourn" and "DJ Muggs vs. Ill Bill". — [MusicBrainz: Artist Credits](https://musicbrainz.org/doc/Artist_Credits)
- Credits "should generally follow the actual credit used on the release", including join phrases ("feat.", "with", "&"). When no join phrase is printed, the default is "an ampersand between the last two artists, and a comma between the others". Split releases use "Artist 1 / Artist 2". — [MusicBrainz Style: Artist Credits](https://musicbrainz.org/doc/Style/Artist_Credits)
- When a person performs under several names they consider separate projects, "you should add each artist separately". Mere name variations are aliases used in credits, and groups are linked to their members. — [MusicBrainz Style: Artist](https://musicbrainz.org/doc/Style/Artist)
- MusicBrainz formerly created collaborations as new artists named "Artist A & Artist B" linked by a "collaboration" relationship. Current guidance prefers multi-artist credits. — [MusicBrainz history: Featuring Artist Style](https://wiki.musicbrainz.org/FeaturingArtistStyle); [Artist Credits](https://musicbrainz.org/doc/Artist_Credits)
- MusicBrainz artist discographies have toggles: official vs all release groups (`all=1`), and various-artists release groups (`va=1`). — [example artist page](https://musicbrainz.org/artist/c3694ddc-f7e5-40dd-9fad-90d11a2c50fa?va=1)
- Discogs links each credit to an artist profile under a Primary Artist Name. An ANV (artist name variation) records how the name appears on the release. "An indexed role will be listed on its own section of the artist's page" (for example, Remix appears under Remixes). Some credits are "non-linked" and "not listed on any Artist pages". — [Discogs Database Guidelines 10. Credits](https://support.discogs.com/hc/en-us/articles/360005006834), [2. Artist](https://support.discogs.com/hc/en-us/articles/360005054753), [Glossary](https://support.discogs.com/hc/articles/360004017694-Database-Glossary) (search snippets; the pages returned 403 when fetched)
- Spotify's API groups an artist's albums as `album`, `single`, `appears_on` or `compilation` (the `include_groups` parameter). The per-album `album_group` field is now marked deprecated. — [Spotify Web API: Get Artist's Albums](https://developer.spotify.com/documentation/web-api/reference/get-an-artists-albums)
- An Apple Music artist page can include Latest Release, Essential Albums, Albums, Singles & EPs, Appears On, and About (bio and Similar Artists). — [Apple Music for Artists / iTunes Partner: artist pages](https://itunespartner.apple.com/music/support/5229-artist-pages). The API defines "Appears On" as "Albums from other artists on which this artist appears or with which they're associated". — [Apple Music API: appears-on-albums view](https://developer.apple.com/documentation/applemusicapi/artists/views-data.dictionary/artistsappearsonalbumsview)

### Inferences
- For books, the parallel is "Books" (where the person is the first author, or every author role) vs "Also appears in" or "Contributions" (editor, translator, anthologies, later-position authors). StoryGraph users ask for the same split.
- In MusicBrainz terms, a Calibre book with authors [A, B] is an artist credit with two artists and the default join ("A & B"). A named team such as "James S. A. Corey" or "Ilona Andrews" is a separate artist (a separate Calibre author), and only a manual link (MusicBrainz's "member of" or "performs as") connects it to the individuals. Calibre has no such link, so a "collaboration page" for a pair can be computed, but a named team cannot be connected to its members automatically.

### Gaps
- I found no Spotify help article describing "Appears On" or "Featuring" on artist pages. The only Spotify source is the API.
- Letterboxd crew-role pages were not researched.

## Q3. Technical data models, and how to build a "pair of authors" page on Calibre

### Takeaway
All the verified models are many-to-many link tables with order and optional role: Hardcover's `contributions`, Open Library's `author_role`, MusicBrainz artist credits, and Calibre's `books_authors_link`. A collaboration view is an intersection query over author sets. None of the verified products shows a computed pair page. MusicBrainz and Discogs show collaborations either as credited-together releases on each member's page or as a separate named artist.

### Cited Findings
- Hardcover `contributions` fields include `author_id`, `contributable_type` ("Book" or "Edition"), `contributable_id`, `contribution` (a role string), `contributor_role_id`, `contributor_specialization_id` and `primary_override` (boolean). Books also carry `cached_contributors`. — [Hardcover Contributions schema](https://docs.hardcover.app/api/graphql/schemas/contributions/), [Books schema](https://docs.hardcover.app/api/graphql/schemas/books/) ([source](https://github.com/hardcoverapp/hardcover-docs/tree/main/src/content/docs/api/GraphQL/Schemas))
- Hardcover's guide to an author's books filters contributions with `contributor_role: {slug: {_eq: "author"}}`, `contributable_type: "Book"`, `canonical_id IS NULL` and `is_partial_book = false`. It orders by `book.users_count desc`, which "puts an author's best-known books first". An author's contributions are capped at 100 per request. — [Hardcover guide: Getting an Author's Books](https://docs.hardcover.app/api/guides/gettingauthorsbooks/) ([source](https://github.com/hardcoverapp/hardcover-docs/blob/main/src/content/docs/api/guides/GettingAuthorsBooks.mdx))
- Calibre's schema (as specified in this repo's libcalibre baseline): `books_authors_link(id INTEGER PRIMARY KEY, book, author)`, indexed on `author` and on `book`. Author order within a book is recovered by `ORDER BY link.book, link.id`. — `crates/libcalibre/src/sql/v26.sql`, `crates/libcalibre/src/queries/matching.rs` (local code)
- Calibre's user interface separates multiple authors with "&" (not "and"), so an author name cannot contain "&". The author sort string for multiple authors follows the same pattern, for example "Last1, First1 & Last2, First2". — [MobileRead forum thread](https://www.mobileread.com/forums/showthread.php?p=3669678) (user reports, not official documentation)
- In Calibre's Tag browser each author is one item. Clicking an item filters the book list. Holding Ctrl/Shift while clicking several items "creates restrictions based on multiple items". Items can be sorted by name, average rating or "popularity" (the number of books with that item). "Manage authors" renames authors and controls author sort. — [Calibre User Manual: GUI / Tag browser](https://manual.calibre-ebook.com/gui.html)

### Inferences
- **Pair or group page (proposed query, not taken from any product):**
  `SELECT book FROM books_authors_link WHERE author IN (:a,:b) GROUP BY book HAVING COUNT(DISTINCT author) = 2`. Use `= COUNT(DISTINCT author)` for books by A and B, possibly with others, or add `AND NOT EXISTS (other author)` for books by exactly A and B. The `author` index makes this cheap.
- **Showing collaborators on an author page:** a "Frequent collaborators" list from a self-join: `SELECT l2.author, COUNT(*) FROM books_authors_link l1 JOIN books_authors_link l2 ON l1.book=l2.book AND l2.author<>l1.author WHERE l1.author=:a GROUP BY l2.author ORDER BY 2 DESC`. Each row links to the pair page. This works like MusicBrainz credits shown on each member's page, without inventing a collaboration entity.
- **Primary vs contributing:** with no roles, position is the best proxy. `link.id` order (position 1 vs later) can split "Books" from "With others" or "Co-written", much as LibraryThing treats the first primary author as the main author. Label co-authored rows "with B" (other authors in link order).
- **Named teams** (a joint pseudonym is a single Calibre author) cannot be inferred. They need user-supplied "member of" links stored outside Calibre's schema, such as Citadel's own database, to stay within libcalibre's scope rules.
- Calibre data often contains anthologies with many authors. A threshold (for example, more than 3 authors means "anthology / various") is a heuristic like Hardcover's "Various" profile or its display override.

### Gaps
- I found no product that offers a computed "A + B together" page for books. The closest equivalents are MusicBrainz and Discogs collaboration credits, and Calibre's multi-item Tag browser restriction, where I could not confirm whether Ctrl-click combines items with AND or OR.
- Calibre's own documentation on "&" separators and comma escaping in author names was not found in the manual. Only forum sources were found.

## Q4. Author and series page grouping and sort orders

### Takeaway
Verified products group by kind of relation (own work vs appears-on vs compilation) and sort by popularity or publication order. Book-specific grouping (series first, then standalones) is a top user request where it is missing, for example on StoryGraph. Series ordering needs position, compilation handling and duplicate handling.

### Cited Findings
- Hardcover series data: `book_series.position` is "the numeric position of the book in the series, for collections it will be the first book". `details` is the text form, for example '1-3' for a compilation. There is also a `compilation` flag and a `featured` flag (the series featured on the book). `series` has `primary_books_count`, described as "Main series books (excluding companions)", plus `is_completed` and a primary `author`. — [Hardcover Book Series schema](https://docs.hardcover.app/api/graphql/schemas/bookseries/), [Series schema](https://docs.hardcover.app/api/graphql/schemas/series/)
- To match the website's series page, Hardcover's guide uses `distinct_on: position`, ordered by `position asc, users_count desc`. It drops partial books and optionally compilations. — [Hardcover guide: Getting All Books in a Series](https://docs.hardcover.app/api/guides/gettingbooksinseries/)
- Hardcover's author-books guide sorts by readers (popularity) by default. — [Getting an Author's Books](https://docs.hardcover.app/api/guides/gettingauthorsbooks/)
- Spotify discography groups: Albums, Singles, Compilations, Appears On. — [Spotify Web API](https://developer.spotify.com/documentation/web-api/reference/get-an-artists-albums)
- Apple Music artist page sections: Latest Release, Essential Albums, Albums, Singles & EPs, Appears On. — [iTunes Partner: artist pages](https://itunespartner.apple.com/music/support/5229-artist-pages)
- StoryGraph users report that the author list is unordered and can't be sorted by date, title or series, and that short stories bury the novels. They ask for series grouping and date or popularity sorting. — [StoryGraph roadmap: easier to navigate books from an author](https://roadmap.thestorygraph.com/requests-ideas/posts/easier-to-navigate-books-from-an-author), [ability to filter/sort author results](https://roadmap.thestorygraph.com/requests-ideas/posts/ability-to-filter-sort-author-results), [author pages](https://roadmap.thestorygraph.com/requests-ideas/posts/author-pages)
- Fantastic Fiction lists an author's books chronologically, grouped by series. — [About Fantastic Fiction](https://www.fantasticfiction.com/about.htm) (search snippet)
- The Calibre Tag browser sorts items by name, rating or popularity (book count). — [Calibre manual](https://manual.calibre-ebook.com/gui.html)

### Inferences
- A layout that maps onto Calibre data: (1) Series sections, ordered by earliest pubdate or by name, with books in `series_index` order. (2) Standalones in pubdate order. (3) "With others" or co-written. (4) Optional "Anthologies" for books with many authors. Provide a flat "All books" view with a sort control (pubdate, title, date added, rating) as the alternative. Popularity isn't available offline, apart from the user's own ratings and read counts.
- Calibre's `series_index` is a float. Treat x.5 values as novellas or companions, like Hardcover's `primary_books_count`, and treat a series whose books have different authors as a cross-author series. Both are heuristics.

### Gaps
- I could not verify the current layouts of Goodreads, Amazon or Apple Books author pages (tabs vs sections, default sort) from primary sources. Kavita's person pages were not found in documentation.

## Q5. "What next" suggestions on entity pages

### Takeaway
Service-side suggestions such as "Readers also enjoyed", "Fans also like" and "Similar artists" are computed from aggregate behaviour across many users. They need a server and expose the user's library or reading data to it. Suggestions that can be computed offline from one user's library are more limited: next unread in series, more unread by this author, frequent collaborators, and books sharing tags or series.

### Cited Findings
- Spotify's "Fans Also Like" is generated from listener behaviour, and artists cannot edit it. — [Spotify for Artists: Fans Also Like](https://support.spotify.com/artists/article/fans-also-like)
- Apple Music's Similar Artists is an API view ("Other artists similar to this artist"). No method is documented, and users report unrelated suggestions. — [Apple Music API: similar-artists view](https://developer.apple.com/documentation/applemusicapi/artists/views-data.dictionary/artistssimilarartistsview); [Apple Community thread](https://origin-discussions2-us-dr-prz.apple.com/thread/255794388)
- Goodreads' "Readers also enjoyed" launched in 2011. A Goodreads librarian said it is powered by an algorithm that analyses books shelved by members. Book Riot found it reflects shelving patterns rather than the qualities a reader liked. Goodreads also has "similar authors" pages (`/author/similar/…`). — [Book Riot](https://bookriot.com/goodreads-readers-also-enjoyed-feature/); [Goodreads similar authors example](https://www.goodreads.com/author/similar/24065995.S_K_Sandvig)
- Hardcover's user book status IDs: 1=Want to Read, 2=Reading, 3=Read, 4=Paused, 5=DNF, 6=Ignored. Lists have `books_count`, `featured`, `followers_count` and `list_books`. — [Hardcover UserBooks schema](https://docs.hardcover.app/api/graphql/schemas/userbooks/), [Lists schema](https://docs.hardcover.app/api/graphql/schemas/lists/)
- Hardcover's series model (position, compilation, `is_completed`, `primary_books_count`) supports "next in series" and "series complete" signals. — [Series schema](https://docs.hardcover.app/api/graphql/schemas/series/)

### Inferences
- **Local and private (no network):** "Next in series" means the lowest `series_index` above the highest index the user has read, using a read-status or progress custom column if present. "More by this author" means unread books ranked by series continuity, then pubdate. "Frequent collaborators" comes from the self-join above. "Same series, other authors" covers shared-world series. "Shares tags with this book" is a Jaccard or overlap count on `books_tags_link`. All of these are SQL over the Calibre DB.
- **Service-backed:** "Missing from your library" (the next book in a series the user doesn't own), "Similar authors" and "Readers also enjoyed" need a provider (Hardcover, Open Library). Each lookup sends book or author identifiers off the device. Make these opt-in, cache them, and label them by source. They should go through the existing `citadel-metadata` providers and their rate limits and circuit breaker.
- Hardcover's series positions plus Calibre's own `series_index` would let Citadel flag gaps ("you have 1, 2, 4") without sending any reading history. A series-ID lookup is enough.

### Gaps
- I found no documentation for StoryGraph's recommendation engine, Amazon's "Customers also bought" on author pages, or Libby's "Similar titles".
- I found no Hardcover public API for "similar books" or recommendations in the schema docs I reviewed.
