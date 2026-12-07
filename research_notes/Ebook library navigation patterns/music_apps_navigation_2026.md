# Music and media app navigation in 2025–2026: Spotify, Apple Music, Roon, Jellyfin (gap-filling pass)

Research date: 2026-12-07, about 17 tool calls. This pass fills gaps left by `media_library_analogues.md` in the same folder. That file already covers the Spotify 2023 artist-profile tabs, the Your Library sidebar, Roon Focus and the 2018 Apple Music artist-page sections, so they are not repeated here.

Source quality: official help pages were often thin or didn't cover what I needed. Apple's Mac Music guide pages (now "for macOS 27", guide v1.7) don't describe the default sidebar items or the Back/Forward buttons in the text I could fetch, and the iPhone guide's Library page didn't load beyond the table of contents. Much of what follows therefore comes from Spotify Community, Apple Community, Roon Community and Jellyfin forum threads. Each finding is labelled with its source type. Items marked **[unverified]** come from general knowledge, not from a source fetched in this session.

## Spotify desktop and mobile: sidebar, history, artist pages, discography, search

### Takeaway
Spotify desktop uses a persistent left Your Library sidebar plus a main pane with back/forward history. Artist pages are one long scroll of sections. "Show all" on the discography opens a dedicated page with type filters (Popular releases / Albums / Singles and EPs / Compilations) and a list or grid toggle, and the filter resets to its default on each visit, which users complain about. Search opens on a curated "Top result" plus a short preview of each type, with filter chips to narrow to one type. Spotify's own API divides an artist's releases into exactly four relationship groups: album, single, compilation and appears_on.

### Cited findings
- **Release grouping in the Web API:** the Get Artist's Albums endpoint's `include_groups` filter takes `album`, `single`, `appears_on` and `compilation`. The (now deprecated) `album_group` response field uses the same four values and "describes the relationship between the artist and the album". If no filter is supplied, all types are returned. — [Spotify Web API: Get Artist's Albums](https://developer.spotify.com/documentation/web-api/reference/get-an-artists-albums) (official)
- **Discography "Show all" filters:** a Spotify staff reply says the full discography is reached in two steps from the artist page on desktop, with filters for albums, singles and compilations. — [Spotify Community: Desktop Full Discography Reinstatement](https://community.spotify.com:443/t5/Live-Ideas/Desktop-Full-Discography-Reinstatement/idi-p/5178453) (forum, staff reply)
- **Filter default resets on every visit:** users report that the discography filter resets each time and they must press "Albums" again. Staff confirmed that "the 'Popular Release' button is set by default every time you access the Discography section". — [Spotify Community: Desktop Full Discography Reinstatement, p.22](https://community.spotify.com/t5/Live-Ideas/Desktop-Full-Discography-Reinstatement/idi-p/5178453/page/22) (forum)
- **List or grid on the discography page:** a user tip says to click the release-date/sort link at the top right of the "show all" page to switch between "list" and "grid". In list view, each album's tracks appear under its cover. A separate request asks for album covers instead of every album expanded with its songs. — [Spotify Community: Desktop Artist Page Discography UI](https://community.spotify.com/t5/Desktop-Mac/Desktop-Artist-Page-Discography-UI-Album-amp-List-view/m-p/5387868/highlight/true); [Spotify Community: Show All – display album covers instead of expanding](https://community.spotify.com/forum/en/discussion/7353125/artist-discography-albums-show-all-display-album-covers-instead-of-expanding-all-albums-songs) (forum)
- **Chronological order regression:** albums and singles were once shown in separate groups instead of in date order. Staff said a fix restored chronological order. — [Spotify Community: Artist Discographies No Longer In Chronological Order](https://community.spotify.com/t5/Your-Library/Artist-Discographies-No-Longer-In-Chronological-Order/m-p/6677262/highlight/true) (forum)
- **No "all songs by artist" view:** this is a long-standing user request. Staff suggested a workaround through an extension menu, "Show all songs". — [Spotify Community: Can't view all songs by artist](https://community.spotify.com/t5/Desktop-Mac/Can-t-view-all-songs-by-artist-in-new-update-Why/m-p/5229711/highlight/true) (forum)
- **"Fans also like"** is a named row on the desktop artist profile. Staff describe it as the former "similar artists", renamed. — [Spotify Community: "Similar artists" missing since UI update](https://community.spotify.com/t5/Desktop-Windows/quot-Similar-artists-quot-is-missing-since-UI-update/m-p/5198741) (forum, staff)
- **"Fans also like" missing on mobile** was logged as an ongoing issue. — [Spotify Community Ongoing Issues](https://community.spotify.com/t5/Ongoing-Issues/quot-Fans-also-like-quot-section-missing-on-mobile-devices/idi-p/6052831) (forum)
- **Artist Pick:** an artist-set spotlight slot that can feature a release, playlist, show, merch or podcast, with an optional comment. It expires after six months by default. — search summary of Spotify for Artists material via [RouteNote: Spotify has updated how artist profiles look](https://routenote.com/blog/spotify-has-updated-how-artist-profiles-look/) (secondary)
- **No 2025 artist-page redesign found:** the latest structural redesign I found is the 2023 Music / Events / Merch tabs, which TechCrunch reported as rolling out on mobile first. Spotify's 2025 artist recap mentions music videos, lossless audio and a desktop Showcase rollout, but no artist-page redesign. — [TechCrunch 2023](https://techcrunch.com/2023/10/05/spotifys-new-artist-profiles-highlight-music-stories-merch-and-events); [Spotify for Artists: 2025 recap](https://artists.spotify.com/en/blog/the-2025-spotify-for-artists-recap)
- **Search grouping on desktop:** desktop search shows the "top 4 songs, artists, albums and playlists each with cover art", and "See All" next to a section expands it. Staff said "Top result" is always an album, artist or playlist, never a song, and that this is expected. — [Spotify Community: Top result always returns album/artist/playlist](https://community.spotify.com/t5/Desktop-Windows/Top-result-of-any-search-always-returns-an-album-an-artist-or-a/td-p/5264608); [Spotify Community: Search UI broke](https://community.spotify.com/t5/Desktop-Windows/Search-UI-broke/td-p/5466937) (forum)
- **Search filter chips:** filters sit right below the search bar and include Top, Artists, Songs, Playlists, Albums, Podcasts & Shows, Episodes and Profiles. The default view stays a curated top-results list. — [Engadget: Spotify search filters](https://engadget.com/spotify-search-filters-music-podcasts-ios-android-162824831.html); [Spotify newsroom: search filter tag](https://newsroom.spotify.com/tag/search-filter/) (press; the coverage is about the mobile rollout)
- **Search scope and advanced tags (official):** search covers songs, albums, artists, audiobooks, playlists, podcasts, genres, moods and profiles. Lyrics search needs at least three words and shows a "Lyrics match" label. Field tags are `year:`, `genre:`, `label:`, `track:`, `album:`, `artist:` and `tag:` (hits from the last two weeks), and they can be combined, e.g. `genre:metal year:1982`. — [support.spotify.com: Search](https://support.spotify.com/us/article/search)
- **Library has its own search and filter**, separate from global Search, in the redesigned desktop Library. Previously the only way to find playlists was the global search bar. — [Spotify newsroom: desktop redesign of Your Library and Now Playing](https://newsroom.spotify.com/?p=23515)

### Inferences
- Spotify treats the artist page as a summary with a capped preview per section, and "Show all" as the place for the complete, filterable list. An author page with a "Books" preview and an "All books" page filtered by kind (series, standalone, anthology contributions) would map directly onto this.
- The `appears_on` group is Spotify's version of "contributions to someone else's work". For books, that means anthologies and works the author edited or introduced.
- The complaint about a filter that resets on every visit suggests that a remembered per-user filter is worth having.
- Keeping two search scopes (global Search vs. in-Library filter) is an established pattern.

### Gaps
- I found no official 2025–2026 section order for the Spotify desktop artist page. The likely order (header with image, name and monthly listeners → Popular → Artist pick → Discography [Popular releases / Albums / Singles and EPs / Compilations] → Featuring [artist] → Fans also like → Appears on → Discovered on → About) is **[unverified]**. The earlier pass found a user report that "Discovered on" was replaced by a "Featuring" section, and this pass found no source naming "Discovered on" at all.
- The large header (artist image, verified badge, monthly listeners) and the back/forward arrows in the top bar, including whether history is per-window and whether mouse side buttons work, are **[unverified]**. No source was fetched.
- The mobile structure (bottom tabs Home / Search / Your Library, plus Create since 2025 on some builds) is only partly sourced. The earlier pass confirmed that Library sits in the bottom bar on mobile and in the sidebar on desktop. The "Create" tab is **[unverified]**.

## Apple Music on macOS and iOS: sidebar, library vs. catalogue, artist pages

### Takeaway
The Mac app's sidebar has a user-editable Library section (hover "Library" → Edit, tick items, drag to reorder). The sharpest navigation problem is the split between library and catalogue: an artist reached from your library shows only the albums you own, and the full catalogue artist page is behind "Show in Apple Music" in the ⋯ menu. On iOS 26 the Library tab is still a list of categories (Playlists, Artists, Albums, Songs, Downloaded) that you drill into. iOS 26 added up to six pinned items above that list. iOS 26.4 gave album and playlist pages a full-screen design but didn't change navigation.

### Cited findings
- **Editable Library sidebar (Mac):** "Move the pointer over Library in the sidebar, then choose Edit." Select the items to show, deselect the ones to hide, then click Done. Items can be dragged to reorder, and "Recent Updates" is given as an optional item. Current guide: "Music User Guide for macOS 27" (v1.7), with copyright 2026. — [Apple: Customize the Music window on Mac](https://support.apple.com/guide/music/mus0cec331d6/mac)
- **iTunes Store** can be shown or hidden in the sidebar via General settings. — [Apple: Change General settings in Music on Mac](https://support.apple.com/en-il/guide/music/mus4130f48)
- **Apple Music sections can't be hidden:** users report there's no longer a way to hide the Apple Music sections (then For You / Browse / Radio) from the Mac sidebar. — [Apple Discussions 253315335](https://discussions.apple.com/thread/253315335); [Apple Discussions 253477263](https://discussions.apple.com/thread/253477263) (forum, 2021)
- **Apple Music on the web** has its own sidebar-customisation help page, so the sidebar model applies there too. — [Apple: Customize the sidebar in Apple Music on the web](https://support.apple.com/guide/music-web/apdm81dfae8d/web)
- **Library-scoped artist pages:** clicking an album's artist link "only shows the albums you have in your library by the artist. In the past it was a link to all of the albums the artist had." The workaround is the artist page's ⋯ menu → "Show in Apple Music". — [Apple Discussions 256053163](https://discussions.apple.com/thread/256053163) (forum)
- **Catalogue artist pages missing releases** that search does find. — [Apple Discussions 255516693](https://discussions.apple.com/thread/255516693) (forum)
- **Separate library and catalogue IDs:** a developer notes that "User Library Artists don't seem to equal Catalog Artists". This points to two separate entity spaces under one UI. — search summary of [Apple Developer Forums profile post](https://origin-devforums.apple.com/forums/profile/manovotny) (forum)
- **Owned vs. streamed is unclear:** a review (April 2025) says "it's not obvious to easily identify purchased music from streamed music on my Mac". The reviewer wants search grouped as Library / Apple Music / Store, notes that a search for Joni Mitchell returned a Jimi Hendrix album, calls the UI "busy", and found the "Kind" column the only reliable way to tell them apart. — [OWC blog: I've tuned out of Apple Music, 2025-04-25](https://eshop.macsales.com/blog/97319-ive-tuned-out-of-apple-music-heres-why/)
- **Multiple libraries:** users are confused by "My Library" alongside a shared "Mac Mini Library" in the library picker. — [Apple Discussions 256186330](https://discussions-cn-prz.apple.com/thread/256186330) (forum)
- **iOS 26 pinning:** up to six albums, playlists, artists or songs can be pinned at the top of Library, above the menu of Playlists, Artists, Albums, Songs and Downloaded. Pins sync through iCloud. On iPad they appear at the top of the sidebar's Library section. Pins have configurable "tap actions" (open, play or shuffle) and appear in widgets. Playlist folders expand and collapse in the iPad sidebar. MacStories criticises the six-pin cap. — [MacStories iOS 26 review, Music](https://www.macstories.net/stories/ios-and-ipados-26-the-macstories-review/15); [9to5Mac: everything new for Apple Music in iOS 26](https://9to5mac.com/2025/09/24/heres-everything-new-for-apple-music-in-ios-26/)
- **iOS 26.4 (early 2026):** full-screen design for album and playlist pages and a visual refresh of the tab bar. Coverage says it is "not a complete redesign" of navigation or library structure. — [9to5Mac: Apple Music in iOS 26.4 has new design](https://9to5mac.com/2026/02/16/apple-music-in-ios-26-4-has-new-design-for-albums-playlists-and-more/)
- **Catalogue artist-page sections** (from the 2018 change, still current per the earlier pass): Essential Album, Albums, Singles & EPs, Live Albums, Compilations, Appears On, plus Top Songs and Similar Artists. — [MacRumors 2018](https://www.macrumors.com/2018/09/10/apple-music-separates-albums)

### Inferences
- Apple's split between library and catalogue is the clearest warning for a book app that mixes "my library" and "provider/catalogue" metadata. When an author page is scoped to the library, the UI should say so and offer a visible route to the wider view, not hide it in an overflow menu.
- Pinning (a capped, synced shortlist above the category list) is a lightweight mobile alternative to a full sidebar.
- On both Mac (editable sidebar) and iOS (editable Library list) users can choose which categories appear. Configurable top-level categories are standard in this space.

### Gaps
- I couldn't confirm the default Mac sidebar item list for macOS 26/27 (Search, Home, New, Radio; Library: Recently Added, Artists, Albums, Songs, Music Videos, Made for You; Playlists). It is **[unverified]**: the fetched guide pages didn't list it.
- I couldn't confirm from sources that the Mac library Artists view is a split list, with the artist list on the left and that artist's albums in the right pane. It is **[unverified]** but long-standing.
- I found no source for the Mac toolbar's Back/Forward buttons.
- I didn't load the detailed iPhone guide page for drill-down in the Library tab. The page loaded only up to its table of contents. Large titles on drill-down are **[unverified]**.

## Roon: browser navigation, history and the Back button

### Takeaway
Roon uses browser-style navigation: a Back arrow with persistent history, and no breadcrumbs that I could find. Most complaints are about Back losing context: it returns to the top of a list instead of the previous scroll position. Users also report no forward button on iOS and mouse back buttons not working on desktop. Focus (covered in the earlier pass) is the filter layer on every browser and on artist pages.

### Cited findings
- **Back loses scroll position:** many threads report that Back returns to the top or first page of Albums or Artists, not the item you opened. Roon 1.8 build 806 fixed one case (Genres → albums/artists). — [Roon Community: Back arrow to where you'd scrolled](https://community.roonlabs.com/t/back-arrow-to-where-youd-scrolled-not-top-of-previous-view/158435); [Back button should take you back to where you were in a list of recordings](https://community.roonlabs.com/t/back-button-should-take-you-back-to-where-you-were-in-a-list-of-recordings/307643); [Scroll position doesn't persist… Fixed in 1.8 build 806](https://community.roonlabs.com/t/scroll-position-doesn-t-persist-genres-your-albums-artists-fixed-in-roon-1-8-build-806/160506); [Artist details should preserve scroll positions](https://community.roonlabs.com/t/artist-details-should-preserve-scroll-positions-of-albums/1301) (forum)
- **Keyboard and mouse:** mouse back/forward buttons and trackpad gestures aren't supported. Keyboard Ctrl+Arrows (PC) and Cmd/Control+Arrows (Mac) navigate history. — [Roon Community: not responsive to Back/Forward mouse buttons](https://community.roonlabs.com/t/roon-ui-not-responsive-to-back-forward-mouse-buttons-or-gestures/112307) (forum)
- **History is persistent:** users describe the history as "perpetual". One thread asks for a Home button that would clear it, and others defend keeping it. — [Roon Community: Could a home button be added](https://community.roonlabs.com/t/could-a-home-button-be-added-in-navigation/90768) (forum)
- **No forward button on iOS** after going back. — [Roon Community: No forward button on iOS](https://community.roonlabs.com/t/no-forward-button-on-ios/146029) (forum)
- **Back button moved** from the bottom to the top of the screen in a recent interface update, and users asked for a placement setting. — [Roon Community: Latest Roon interface update – Back button position](https://community.roonlabs.com/t/latest-roon-interface-update-back-button-position/324306) (forum)
- **Back after search** behaves unexpectedly, according to one thread. — [Roon Community: Back button behavior when searching](https://community.roonlabs.com/t/back-button-behavior-when-searching/10230) (forum)

### Inferences
- If a product has Back, users expect it to restore the exact previous state: scroll position, focus filters and the selected item. Losing that is the main source of friction. Treat state restoration as a requirement, not polish.
- On desktop, mouse buttons 4/5 and trackpad swipes are expected to drive the same history.

### Gaps
- I found no evidence that Roon has breadcrumbs. I found no official Roon KB article on navigation or history.
- I didn't re-verify the current Roon 2.x artist-page section order.

## Jellyfin web: library tabs, person pages, filters

### Takeaway
A Jellyfin web movie library is one page with a row of tabs (Movies, Suggestions, Favorites, Collections, Genres, and similar) plus a filter and sort dialog. The person page lists a person's titles in one alphabetical list without separating roles, and users have asked for role separation.

### Cited findings
- **Library tabs:** a Linux Format guide (Oct 2023) describes "a range of library views, from Suggestions to Genres". It names Favorites (items you marked with the heart icon) and Collections (movies grouped by franchise or other criteria). — [Linux Format via PressReader, 2023-10-17](https://www.pressreader.com/australia/linux-format/20231017/282308209755847) (magazine)
- A forum user lists the Movies view options as Suggested, All Items and Genres. The By Letter and Genres views use horizontal rows, and you can't open a single genre as a full poster wall. — [Jellyfin Forum: improve client usability](https://forum.jellyfin.org/t-improve-client-usability?pid=55476) (forum)
- **Collections:** movies stay in the Movies tab and collections appear in the Collections tab. "Group movies into collections" (Dashboard › Libraries › Display) replaces member movies with the collection's poster in the movie list. One user reports collections from another library leaking into the Collections tab. — [Jellyfin Forum: show collections in movies](https://forum.jellyfin.org/t-solved-show-collections-in-movies); [Jellyfin Forum: collections tab mixing libraries](https://forum.jellyfin.org/t-collections-tab-mixing-libraries-displaying-collection-on-movie-page?pid=56410) (forum)
- **Person page:** titles are "only sorted alphabetically, regardless if he directed the movie, wrote it, acted in it". There's a separate request for the page to show only the main credit (directing for a director, acting for an actor). A forum reply says changing this means modifying jellyfin-web. — [Jellyfin Forum: change actor sort order](https://forum.jellyfin.org/t-change-actor-sort-order); [Jellyfin Forum: separate main credit in people page](https://forum.jellyfin.org/t-separate-main-credit-directing-for-director-acting-for-actor-in-people-page?pid=73461) (forum)
- **Third-party cast browser:** the "Trombee" community plugin adds a cast grid with a Person-type filter (Actors, Directors, Writers, Guest Stars) and sorting by number of appearances or by name. This shows demand that core Jellyfin doesn't meet. — [Jellyfin Forum: Trombee](https://forum.jellyfin.org/t-trombee-%E2%80%94-browse-your-entire-cast-library-at-a-glance) (forum, 2026)
- The official Jellyfin docs page on movies covers only file naming, not UI navigation. — [jellyfin.org: Movies](https://jellyfin.org/docs/general/server/media/movies/)

### Inferences
- When a person page doesn't separate roles, users complain. A book app's author page should group by role (author vs. editor, translator, illustrator, or contributor) and sort within each group by date or series, not alphabetically.
- Tabs inside a library page (all items, suggestions, favourites, collections, genres) are a well-worn pattern, but Jellyfin users find genre browsing in horizontal rows weak compared with a full grid.

### Gaps
- I didn't fetch the exact current tab list for Jellyfin 10.10/10.11 movie and music libraries, or the contents of the filter dialog (Played/Unplayed, Favorites, genres, years, and so on). Those are **[unverified]**.

## Cross-app user complaints about navigation

### Takeaway
The complaints repeat across these apps. Complete lists are hidden behind summaries or menus (Spotify "Appears on" and discography, Apple's catalogue artist page). Filters and positions don't persist (Spotify's discography filter, Roon's Back scroll position). Scopes are confused (Apple library vs. catalogue, owned vs. streamed). Person and artist pages don't separate roles or release types well (Jellyfin, and Spotify's missing all-songs view).

### Cited findings
- Spotify: the discography filter resets to the default each visit; there's no all-songs list; the order regressed from chronological; "Fans also like" went missing on mobile. — sources in the Spotify section above.
- Spotify: the desktop Library sidebar redesign drew requests to restore the old layout (covered in the earlier pass). — [Spotify Community idea: Go back to the old library layout](https://community.spotify.com/t5/Idea-Submissions/Desktop-Your-Library-Go-Back-To-the-Old-Library-Layout-on/idi-p/5531380)
- Apple Music: library-scoped artist pages; owned and streamed items mixed together; incomplete catalogue artist pages; a busy UI. — sources in the Apple section above.
- Roon: Back loses scroll position; no forward button on iOS; no mouse-button support. — sources in the Roon section above.
- Jellyfin: the person page has no role separation; collections leak across libraries. — sources in the Jellyfin section above.

### Inferences
- These four failure modes give a clear checklist for an e-book library's navigation: (1) every summary section links to a complete, filterable list; (2) Back restores scroll position and filters; (3) the current scope (this library vs. external metadata) is labelled; (4) person pages group by role and type.

### Gaps
- Reddit sentiment wasn't sampled in this pass. The evidence is from vendor forums and press.
