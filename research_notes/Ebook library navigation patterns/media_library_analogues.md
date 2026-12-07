# Media library apps as analogues for e-book library navigation (music, film, photo)

Research date: 2026-12-07. I used about 16 tool calls. Several official help pages returned 403 or 404: the Lightroom filter-bar page, the Discogs master-release guideline (en-us URL), Spotify's "sort and filter Your Library" and the Roon Focus KB page. Some findings therefore come from search-result summaries of the official pages rather than full reads, and are marked as such. I didn't reach Jellyfin, Apple TV, Infuse or Plex person pages, so they appear under Gaps.

## How do artist and person pages group works, in what order, and with what default view?

### Takeaway
Music services split an artist's works by **release type**: popular first, then albums, singles/EPs, compilations, then "appears on" (other people's releases), then related artists. Film and catalogue sites (Letterboxd, Discogs) split a person's works by **role** (Director / Writer / Actor…). They then add a filter-and-sort panel over a poster grid, and on Discogs fold each title's editions into one expandable row.

### Cited findings
- **Spotify artist profile (2023 redesign):** three tabs in this order: **Music, Events, Merch**. The Music tab holds tracks and albums, Clips, fundraising links, popular releases, playlists, Artist Pick, bio, links to other platforms, **"Fans Also Like"** and **"Appears On"**. "Appears On" covers albums and compilations where the artist appears, including as songwriter or producer. — [TechCrunch, 2023-10-05](https://techcrunch.com/2023/10/05/spotifys-new-artist-profiles-highlight-music-stories-merch-and-events)
- Spotify users report the "Appears On" section disappearing or showing only a random subset under "see all". A community moderator pointed them to Albums > "See discography" for the complete list. — [Spotify Community, "Appears On section is gone"](https://community.spotify.com/t5/Desktop-Windows/quot-Appears-On-quot-section-is-gone/td-p/4960611); [Spotify Community, "How to see the entirety of Appears on"](https://community.spotify.com/t5/Desktop-Windows/How-to-see-the-entirety-of-the-quot-Appears-on-quot-section-from/td-p/5224498)
- Spotify replaced the older "Discovered On" section with a "Featuring (artist name)" section that lists only Spotify-owned playlists (user report). — [Spotify Community idea thread](https://community.spotify.com:443/t5/Idea-Submissions/Desktop-Please-bring-back-quot-Discovered-by-quot-playlist-list/idc-p/5187218)
- Spotify has an official help page on the "artist details" section of artist pages. I saw it only as a search result and didn't read it. — [support.spotify.com: About the artist details section](https://support.spotify.com/us/article/about-the-artist-details-section/)
- **Apple Music artist page (2018 change):** the single combined list was split into sections. An **"Essential Album"** sits at the top, then **"Albums"** (studio albums), then **"Singles & EPs," "Live Albums," "Compilations,"** and **"Appears On"**. Not every artist gets every section. — [MacStories](https://www.macstories.net/news/apple-music-gains-better-organization-of-releases-on-artist-pages/); [MacRumors, 2018-09-10](https://www.macrumors.com/2018/09/10/apple-music-separates-albums)
- Current Apple Music artist pages show **Top Songs**, **Singles & EPs** and **Similar Artists** sections. This comes from a search summary of live music.apple.com pages. — e.g. [music.apple.com/artist/5864936](https://music.apple.com/artist/5864936)
- Apple Music users report releases missing from an artist page's discography even though search finds them. — [Apple Discussions thread 255516693](https://discussions.apple.com/thread/255516693)
- **Letterboxd person page** (fetched live: /director/denis-villeneuve/):
  - **Role tabs with counts:** Director (26), Actor (15), Writer (10), Camera Operator (4), Producer (3), Editor (2), Executive Producer. Each role has its own URL, e.g. `/actor/<name>/`.
  - **Body:** a bio (with a TMDB link) above a poster grid.
  - **Filter panel**, grouped as:
    - Visibility: "Fade watched films", custom posters
    - Account: show/hide watched, liked, rated, logged, in watchlist, owned…
    - Content: short films, TV, documentaries, unreleased
  - **Sort by:** Popularity (All time / This week / This month / This year), **"Billing Order"**, Film Name, Release Date (Newest/Earliest First), Average Rating, Your Rating, Film Length.
  - **Separate filters:** Service (JustWatch-powered), Genre ("Any genre" plus 19 genres) and Decade ("Any decade", "Upcoming", 2020s back to 1870s).
  — [letterboxd.com/director/denis-villeneuve/](https://letterboxd.com/director/denis-villeneuve/); role URL pattern also noted by [a scraper's docs](https://uithub.com/L-Dot/Letterboxd-list-scraper)
- Letterboxd filters are encoded in URL path segments, e.g. `/<user>/films/decade/1950s/genre/drama/` (from third-party tool docs, not Letterboxd). — [Letterboxd-list-scraper](https://uithub.com/L-Dot/Letterboxd-list-scraper)
- **Discogs:**
  - An Artist Page is "a page containing the releases that form the discography of the artist, plus additional biography and artist images."
  - On Artist and Label pages, a **Master release** appears as the release title "followed by an arrow and the number of versions in gray". Clicking the arrow expands its versions inline.
  - The Master page lists every release (version) under that master.
  - A **Key Release** "best represents the title and image" for the master.
  — [Discogs Database Guidelines 16: Master Release](https://support.discogs.com/hc/articles/360005055493-Database-Guidelines-16-Master-Release); [Discogs Database Glossary](https://support.discogs.com/hc/articles/360004017694-Database-Glossary)
- **Roon artist page:** you can filter an artist's catalogue with "Artist Focus" from the artist page. — [Roon blog, Feature Spotlight: Focus, 2022-07-22, updated 2024-09-25](https://blog.roonlabs.com/roon-feature-spotlight-focus/)

### Inferences
- For e-books, the music pattern maps to: Popular/most-read → Series (ordered) → Standalone novels → Collections/anthologies → "Appears in" (anthologies, forewords, translations) → Similar authors.
- The film/catalogue pattern maps to **role tabs** for Calibre-style contributors (Author / Editor / Translator / Illustrator), with counts shown on each tab.
- Discogs' master/release folding is a direct analogue for **one work with many editions or formats** (EPUB/PDF/MOBI, or several editions). Show one row per work with "N versions" that expands inline, and choose a representative "key" edition for the cover and title.
- Users complain when grouped sections ("Appears On", discography) silently omit items. An e-book app should keep a "see all"/complete list that is exhaustive and doesn't depend on curation.

### Gaps
- I found no official, current (2026) section order for Spotify or Apple Music artist pages. Both change often, and the cited sources are 2018–2023. The exact current Spotify order ("Popular → Popular releases / Discography with Albums / Singles and EPs / Compilations → Featuring → Fans also like → Appears On → Discovered on") is from memory and **unverified**.
- I didn't verify Discogs artist-page tabs (Releases / Appearances / Credits role filters) from an official source.
- I didn't verify Plex, Jellyfin, Apple TV and Infuse person pages.

## How do they combine a desktop sidebar with back/forward history, and do any use paths or breadcrumbs?

### Takeaway
Spotify moved its library from a full page into a **persistent left sidebar** with chips and sort, and keeps the main pane for browsing with back/forward. Apple Music and Apple Photos use a classic source-list sidebar (Library items, Playlists/Albums, pinned items) whose order users can customise. I couldn't confirm breadcrumbs in any of these apps from sources.

### Cited findings
- **Spotify Your Library location:**
  - Mobile: in the bottom menu bar.
  - Desktop and web: in the side menu.
  - The help page mentions filters at the top of Liked Songs, "search in your collection," and a mobile-only "Make this a playlist" that creates a static playlist from the current filtered Liked Songs.
  — [support.spotify.com: Your Library](https://support.spotify.com/us/article/your-library/)
- **Spotify desktop Your Library sidebar** (from Spotify staff and community posts):
  - The old full-page Your Library "in the main browsing area is being discontinued".
  - Filters and sort live in the sidebar, and chosen "filters and sort options will be remembered across restarts".
  - "Use compact library layout" removes cover art.
  - "Custom Order" sort restores manual playlist order.
  — [Spotify Community, "Desktop: New Your Library sidebar"](https://community.spotify.com/t5/Your-Library/Desktop-New-Your-Library-sidebar/td-p/5571384/page/3); [Spotify Community, "What's up with this new desktop UI"](https://community.spotify.com:443/t5/Your-Library/What-s-up-with-this-new-desktop-UI/m-p/5525566)
- **Apple Music (Mac, guide v1.7 for macOS 27):**
  - The sidebar has a **Library** group (Recently Added, Artists, Albums, Songs and more) and a **Playlists** group.
  - Each Library view has a **Sort pop-up in the top-right corner** that includes an "Only Favorites" filter.
  — [Apple Support: Music on Mac](https://support.apple.com/guide/music/musf33a29ebf/mac)
- **Apple Photos (Mac, guide for macOS 27 "Golden Gate" / Tahoe 26):**
  - Content is organised into **collections**, "including Memories, Pinned, Albums, People & Pets, and more".
  - Sidebar sections named: **Pinned, Albums, Sharing, Media Types, Utilities (incl. Imports), Projects**.
  - Users can drag to reorder sidebar sections and collections, Control-click to Pin/Unpin, collapse categories with disclosure arrows, and use "Collapse All" or "Reorder" in Collections.
  — [Apple Support: Browse photo collections in Photos on Mac](https://support.apple.com/guide/photos/browse-photo-collections-phtf6b8c37c3/mac)
- **Roon:**
  - Browsers such as Artists open from a "navigation icon".
  - **Bookmarks** sit in a Bookmark tab at the top right. Saving a Focused view as a bookmark replays that view, and new items that match are included automatically.
  - Users report bookmarks keep Focus settings but not later text "filtering".
  — [Roon Help: Artists](https://help.roonlabs.com/portal/en/kb/articles/artists); [Roon blog: Focus](https://blog.roonlabs.com/roon-feature-spotlight-focus/); [Roon Community: Bookmark is ignoring focus](https://community.roonlabs.com/t/bookmark-is-ignoring-focus/249166); [Roon Community: Do focused bookmarks work when browsing?](https://community.roonlabs.com/t/do-focused-bookmarks-work-when-browsing/249193)
- **Plex:**
  - A library has tabs such as **Recommended (Suggestions), Library, Collections, Playlists** (user description). "Library Recommended" is the Recommended tab when viewing a particular library.
  - Collections can be promoted to rows on Home or a library's Recommended screen (Plex Pass).
  — [Plex Forum: Add Additional Tabs](https://forums.plex.tv/t/add-additional-tabs/814528); [Plex Forum: Advanced Collections](https://forums.plex.tv/t/advanced-collections/790259)

### Inferences
- "Saved Focus as bookmark" (Roon) and Lightroom filter presets suggest that a **saved filtered view** is a first-class sidebar item in these apps. It is effectively a smart shelf that updates live.
- User-reorderable and pinnable sidebars (Photos) suggest letting users pin authors, series or shelves to the sidebar.

### Gaps
- I found no source confirming Roon breadcrumbs, or how Spotify and Apple Music show "where am I" (large header vs window title). The presence of back/forward arrows in both desktop apps is common knowledge but **not verified** in this session.
- I didn't fetch Apple Photos People/Places detail pages or back-navigation behaviour. The Photos guide page doesn't describe back navigation.

## How do filters work inside a place, such as Roon's Focus?

### Takeaway
The strongest pattern is **Roon Focus**: a faceted panel available inside every browser and on the artist page. It shows parameters as clickable values, a second click turns a value into NOT (shown in red), and a result count updates as filters combine. Lightroom's filter bar (Text / Attribute / Metadata columns, combined with AND, saved as presets) and Letterboxd's sidebar facets are the other strong models.

### Cited findings
- **Roon Focus:**
  - Available in the Albums, Tracks, Artists, Composers and Compositions views, and from an artist page.
  - Parameters include Performers, Type, Format, Production, Sample Rate, "Played in the Last…", Release Date (a year slider via "View more"), Bit Depth and Storage.
  - Clicking a value applies it. Clicking again inverts it ("When it turns red, the focus parameter is inverted").
  - Filters combine, narrowing results, with counts such as "17 albums".
  - **Filter** is a separate text-match box.
  — [Roon blog: Focus](https://blog.roonlabs.com/roon-feature-spotlight-focus/); [Roon Help: Albums](https://help.roonlabs.com/portal/en/kb/articles/albums); [Roon Help: Tracks](https://help.roonlabs.com/portal/en/kb/articles/tracks)
- **Roon Artists browser:**
  - Focus by country of origin, genre, and individual vs group. The Inspector adds more criteria.
  - The Sort menu includes "most played", with an arrow to reverse the order.
  — [Roon Help: Artists](https://help.roonlabs.com/portal/en/kb/articles/artists)
- **Roon Focus limits differ by context:**
  - In the artist discography browser, Focus doesn't offer date.
  - In the album browser it doesn't offer primary artist.
  — [Roon Community search result: Focus filter issue](https://community.roonlabs.com/t/focus-filter-issue-with-grateful-dead-archive-bootleg-artists-ref-wleydv/285677) (forum, user-reported)
- **Lightroom Classic Library Filter bar:**
  - Three modes: **Text** (any indexed field), **Attribute** (flag, edit status, stars, colour label, copies) and **Metadata** (up to eight columns, each with a header pop-up menu, drag to resize).
  - Modes can be combined, and results must match all filters.
  - Settings save as presets via the Custom Filter menu.
  - Summarised from search results of the Adobe page. The full page returned 403.
  — [Adobe: Find photos in the catalog](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/finding-photos-catalog.html); [Adobe: Metadata filters in Lightroom Classic](https://helpx.adobe.com/dk/lightroom-classic/help/metadata-filters-in-lightroom-classic.html)
- **Letterboxd:** person pages offer the facets listed under the first question (Service, Genre, Decade, account state such as watched or in watchlist, content types, Sort). — [letterboxd.com person page](https://letterboxd.com/director/denis-villeneuve/)
- **Plex:** users filter a library (e.g. by actor) and save the result as a smart collection, which then appears across apps. Native actor/director tabs were only requested in the forums, and I found no evidence they shipped. — [Plex Forum: Advanced Collections](https://forums.plex.tv/t/advanced-collections/790259); [Plex Forum: Add Additional Tabs](https://forums.plex.tv/t/add-additional-tabs/814528)

### Inferences
- For e-books:
  - Inside an author page, offer a scoped facet panel (series, format, read/unread, rating, language, publication decade, tags) with NOT toggling and live counts.
  - Let users save the result as a smart shelf or bookmark.
  - Make "hide read" or "fade read" a one-click toggle (Letterboxd "Fade watched films").
- Roon's differing Focus parameters per context drew complaints. Facets should be consistent wherever the same entity type is listed.

### Gaps
- I couldn't confirm Lightroom's filter **lock** (keeping a filter across folders/collections) because the Adobe page returned 403.
- I didn't verify how Plex shows active filters (chips vs a dropdown summary).

## How does the desktop layout translate to phone in the same product?

### Takeaway
The only sourced example is Spotify: the desktop side menu becomes a bottom-bar Library tab on mobile, and some functions are mobile-only (such as "Make this a playlist" from filtered Liked Songs).

### Cited findings
- Spotify: Your Library is in the menu bar on mobile and in the side menu on desktop and web. Saving, following and adding-to-playlist actions differ by device. — [support.spotify.com: Your Library](https://support.spotify.com/us/article/your-library/)
- Spotify desktop users criticised "mobile-style design choices" in the desktop Library sidebar. — [Spotify Community, "Desktop: New Your Library sidebar"](https://community.spotify.com/t5/Your-Library/Desktop-New-Your-Library-sidebar/td-p/5571384/page/3)

### Inferences
- A sidebar of sources plus filter chips can collapse into a bottom tab bar with a Library tab whose chips sit at the top. Spotify uses the same chip model on both platforms, so the mental model carries across.

### Gaps
- I didn't verify the phone layouts for Apple Music (iOS Library list), Photos for iOS (single scrolling Collections view since iOS 18), Plex, Roon remote or Letterboxd. Training-data knowledge only, **unverified** here.

## What do users complain about in these apps' navigation?

### Takeaway
The complaints come back to the same few points: navigation was forced into a cramped sidebar, column-header sorting was lost, filters are hidden in submenus, curated sections are incomplete, and saved views don't keep all of their state.

### Cited findings
- **Spotify desktop Library redesign (2023):**
  - Users complained that "the only way to look at albums is to filter the sidebar".
  - Custom playlist order was removed except inside folders.
  - Users asked "why can't users click the column headings to sort, and why is there a separate submenu for filters?"
  - Users asked for a full-screen library view and for the Home section to be hideable.
  - Staff said they would forward the feedback. No reversal is shown in these threads.
  — [Spotify Community, "Desktop: New Your Library sidebar"](https://community.spotify.com/t5/Your-Library/Desktop-New-Your-Library-sidebar/td-p/5571384/page/52); [Spotify Community idea: "Go Back To the Old Library Layout"](https://community.spotify.com/t5/Idea-Submissions/Desktop-Your-Library-Go-Back-To-the-Old-Library-Layout-on/idi-p/5531380); [Spotify Community, "What's up with this new desktop UI"](https://community.spotify.com/t5/Your-Library/What-s-up-with-this-new-desktop-UI/td-p/5525566/page/13)
- **Spotify "Appears On"** is missing or incomplete. — [Spotify Community](https://community.spotify.com/t5/Desktop-Windows/quot-Appears-On-quot-section-is-gone/td-p/4960611)
- **Apple Music:** artist discographies are missing releases that search still finds. — [Apple Discussions](https://discussions.apple.com/thread/255516693)
- **Roon:**
  - Bookmarks drop the text filter.
  - Focus parameters are inconsistent across browsers.
  - A long-running thread asks Roon to fix "basic usability stuff".
  — [Roon Community: Bookmark is ignoring focus](https://community.roonlabs.com/t/bookmark-is-ignoring-focus/249166); [Roon Community: basic usability](https://community.roonlabs.com/t/roon-could-you-please-get-the-basic-usability-stuff-out-of-the-way-whilst-you-blaze-new-trails/91881?page=8)
- **Plex:** users repeatedly request browsing by director/actor/studio (a "Categories" tab exists only for genres, per a user). — [Plex Forum: Add Additional Tabs](https://forums.plex.tv/t/add-additional-tabs/814528); [Plex Forum: Group library by directors](https://forums.plex.tv/t/group-library-by-directors/674354/4)

### Inferences
- An e-book library manager should:
  - keep a full-width, sortable table/grid for the library (column-header sort), not only a sidebar list
  - keep active filters visible as chips
  - let saved views keep every part of their state
  - let users browse by any contributor facet (author, translator, publisher), not just genre

### Gaps
- I found no systematic or quantitative studies. All sentiment comes from forum threads.
- I didn't search for 2024–2026 complaints about Apple Music (e.g. iOS 18/26 redesigns) or Apple Photos (the iOS 18 single-view redesign was widely criticised, but this is **not sourced here**).
