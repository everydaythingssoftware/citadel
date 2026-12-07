# Mobile navigation guidance for a desktop-first library app

Scope: how a Mac-first content-collection app (sidebar + list + detail) should carry its navigation to a phone-width web build. Sources accessed 2026-12-07. Apple HIG text was read from the HIG's own JSON data (developer.apple.com/tutorials/data/design/human-interface-guidelines/*.json), which carries the same text as the rendered pages. Material Design pages (m3.material.io) render client-side and could not be read directly; Android developer docs were used instead.

## 1. NN/g: tab bars vs hamburger, drill-down, back, breadcrumbs, filters, scoped search

### Takeaway
NN/g's quantitative data (2016, still its reference study) says hiding navigation behind a menu cuts its use and discoverability on phones as well as desktop. Visible or "combo" navigation (a few visible items plus a menu) wins. On mobile, breadcrumbs should shrink to the last level or a single "up to parent" link and never wrap. Filters should be a labelled overlay that keeps the results and their count visible. Scoped search is risky unless the scope is obvious and defaults to "all".

### Cited Findings
**Hidden vs visible navigation (quantitative)**
- Study: 179 participants, 6 live sites, desktop and smartphone. Navigation was used in this share of cases: desktop hidden 27%, visible 48%, combo 50%; mobile hidden 57%, combo 86%. Visible navigation was not tested on mobile. — [NN/g, Pernice & Budiu, "Hamburger Menus and Hidden Navigation Hurt UX Metrics", 2016-06-26](https://www.nngroup.com/articles/hamburger-menus/)
- Hidden navigation cut content discoverability by more than 20% compared with visible or combo, on both desktop and mobile. Perceived task difficulty on a 1–7 scale was 2.6 for hidden, 2.3 for combo and 2.1 for visible. On mobile, hidden navigation was 15% slower than combo. — [same](https://www.nngroup.com/articles/hamburger-menus/)
- Companion mobile article: the combo site had 89% navigation use against 44% for a hidden-menu site, with first navigation use at 24 s against 33 s. Recommendations: use visible or combo navigation, which suits 4–5 top-level choices; give navigation a larger footprint; consider making it sticky. If a menu must be hidden, make it look tappable and add a legible label. — [NN/g, "How to Make Navigation (Even a Hamburger) Discoverable on Mobile", 2016-07-24](https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/)

**Pattern primer**
- On tab and navigation bars, the primer says they "are well suited for sites with relatively few navigation options". It gives 4–5 options as the practical ceiling before touch targets get too small. — [NN/g, Budiu, "Basic Patterns for Mobile Navigation: A Primer", 2015-11-15](https://www.nngroup.com/articles/mobile-navigation-patterns/)
- On the hamburger, the primer says it "can contain a fairly large number of navigation options in a tiny space". It is the least discoverable option ("out of sight is out of mind"), best for "content-heavy, browse-mostly sites and apps". Teams that use one "need to think seriously about supporting navigation in other ways". — [same](https://www.nngroup.com/articles/mobile-navigation-patterns/)
- On the navigation hub (the home page as a list of sections, i.e. drill-down), the primer says it "can work well in task-based websites and apps, especially when users tend to limit themselves to using only one branch". The cost is that it "incurs an extra step (back to the hub) for each use of the navigation". — [same](https://www.nngroup.com/articles/mobile-navigation-patterns/)
- iOS reserves the horizontal edge swipe for Back, which makes swipe-to-open menus problematic. — [same](https://www.nngroup.com/articles/mobile-navigation-patterns/)

**Breadcrumbs on mobile**
- Guideline 11: "Consider Shortening the Breadcrumb Trail to Include Only the Last Level(s)". The reason given is to avoid "a long, crowded breadcrumb trail that eats up precious mobile real estate". Also: "a single breadcrumb pointing up a level may be all that is necessary." — [NN/g, "Breadcrumbs: 11 Design Guidelines for Desktop and Mobile", 2018-12-23, reviewed 2026-09-01](https://www.nngroup.com/articles/breadcrumbs/)
- "Don't Use Breadcrumbs that Wrap to Multiple Lines". Tap targets should be "at least 1 cm X 1 cm". Shortening is a mobile-only compromise: "On desktop — where there's more room — always show the full trail." — [same](https://www.nngroup.com/articles/breadcrumbs/)

**Tabs and segmented-style controls on small screens**
- When tabs overflow, the tab list often becomes a scrolling carousel, which makes hidden tabs less discoverable and costlier to reach. "The fewer tabs, the better." Labels should be one or two words. "Accordions are particularly useful on mobile devices, where they work better than tabs due to the limited screen space." — [NN/g, "Tabs, Used Right", 2024-08-02, reviewed 2026-09-02](https://www.nngroup.com/articles/tabs-used-right/)

**Mobile filters and facets**
- Facets appear as a tray overlaid on the results ("push-out" panel; Amazon, eBay). The results "are always visible in the background, and can be seen to change as the user makes her facet selections". "The total number of results is always visible." Text labels "Filter"/"Refine" are "far more understandable than cryptic icons". The article does not cover applied-filter displays or batch apply. — [NN/g, Whitenton, "Mobile Faceted Search with a Tray", 2015-07-26](https://www.nngroup.com/articles/mobile-faceted-search/)
- Baymard says sites "should provide an 'Applied Filters Overview' on both desktop and mobile". On mobile, users otherwise must "reopen the filtering interface to remove filter choices". Its recommendation is a horizontally scrolling list with clear truncation, or stacked removable chips above results with a "See all applied filters" option. Don't show only a count of applied filters. 28% of benchmarked sites have no overview. — [Baymard, "How to Design Applied Filters", 2020-10-06, updated 2026-05-13](https://baymard.com/blog/how-to-design-applied-filters)
- Baymard also says a separate filter screen with a sticky apply button can work well on mobile. — [Baymard, ecommerce filter UI](https://baymard.com/learn/ecommerce-filter-ui) (seen via search snippet only; not read in full)

**Scoped search**
- Users "overlook, misunderstand, and forget about the search scope". NN/g's advice: "Always set the default scope to 'all'", use strong visual cues near the box and at the top of results, and offer a one-click "search everything". "Users are more likely to change the search scope in retrospect than during their first search attempt." The article does not discuss mobile. — [NN/g, Sherwin, "Scoped Search: Dangerous, but Sometimes Useful", 2015-01-18](https://www.nngroup.com/articles/scoped-search/)

### Inferences
- A desktop sidebar of more than 5 destinations (library, shelves, authors, series, tags…) should not become a hamburger-only drawer on phones. The NN/g data favours a small visible set (a tab bar of 3–5) plus a "More" or "Browse" list for the rest, the "combo" pattern.
- A deep sidebar hierarchy maps naturally onto the "navigation hub" / drill-down pattern on a phone. Its known cost is the extra trip back to the hub, which argues for keeping the hub one tap away (a tab).
- A desktop path bar or breadcrumb should collapse on mobile to a single "< Parent" back link plus a title, not a truncated multi-level trail.
- Search inside a collection (e.g. one shelf) should state its scope prominently and offer "search whole library" in the results, following the NN/g scoped-search guidance.

### Gaps
- NN/g's hidden-navigation studies date from 2015–2016 and tested websites, not apps. I found no newer NN/g quantitative replication. NN/g's later articles still cite these results.
- I did not find a dedicated NN/g article on mobile back buttons or large titles. The Apple HIG covers both (section 2).

## 2. Apple HIG: tab bars, sidebars, split views, toolbars and large titles, search; how Apple's apps do it

### Takeaway
Apple's position (HIG updated through June 2026) is "tab bar first" on iPhone. On iPad a sidebar-adaptable tab bar lets the same top-level sections show as tabs or as a richer sidebar. Split views collapse to a single stack on compact widths. Functionality must stay the same across size classes; only the amount shown on screen changes. Search can be a tab, a toolbar item or an inline field scoped to a list, with scope bars and tokens to narrow it.

### Cited Findings
**Tab bars** ([HIG Tab bars, change log latest 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/tab-bars))
- Tab bars "let people quickly switch between sections of the view while preserving the current navigation state within each section."
- "Use a tab bar to support navigation, not to provide actions… use a toolbar instead."
- "Make sure the tab bar is visible when people navigate to different sections… If you hide the tab bar, people can forget which area of the app they're in."
- On tab count: "it's generally easier to navigate among fewer tabs. Where available, consider a sidebar or a tab bar that adapts to a sidebar as an alternative for an app with a complex information structure."
- "Avoid overflow tabs… The More tab makes it harder for people to reach and notice content on tabs that are hidden."
- "Don't disable or hide tab bar buttons, even when their content is unavailable… If a section is empty, explain why."
- On iOS, the tab bar floats at the bottom. It "can include a dedicated search tab at the trailing end". It can minimize on scroll when it has an accessory (e.g. Music's MiniPlayer).
- On iPadOS the tab bar sits near the top, either fixed or "with a button that converts it to a sidebar" (`sidebarAdaptable`). For customizable tabs, "aim for a default list of five or fewer to preserve continuity between compact and regular view sizes."

**Sidebars** ([HIG Sidebars, change log latest 2026-06-08](https://developer.apple.com/design/human-interface-guidelines/sidebars))
- "A sidebar requires a large amount of vertical and horizontal space. When space is limited… a more compact control such as a tab bar may provide a better navigation experience. For many apps, you don't need to choose between a tab bar or sidebar."
- "In general, show no more than two levels of hierarchy in a sidebar. When a data hierarchy is deeper than two levels, consider using a split view interface that includes a content list between the sidebar items and detail view."
- iOS/iPadOS: the sidebarAdaptable style "responds automatically to rotation and window resizing, providing a version of the control that's appropriate to the width of the view." Also: "Consider using a tab bar first."
- macOS: "Consider automatically hiding and revealing a sidebar when its container window resizes" (Mail is the example). "Avoid hiding the sidebar by default to ensure that it remains discoverable."

**Split views** ([HIG Split views](https://developer.apple.com/design/human-interface-guidelines/split-views))
- "Persistently highlight the current selection in each pane that leads to the detail view."
- iOS: "In a compact environment, such as iPhone in portrait orientation, it's difficult to display multiple panes without wrapping or truncating the content."
- iPadOS: "Account for narrow, compact, and intermediate window widths… ensure that it's possible to navigate between the various panes in a logical way."

**Layout and size classes** ([HIG Layout](https://developer.apple.com/design/human-interface-guidelines/layout))
- "Determine layout based on size classes, not device type or orientation."
- "Keep functionality the same as size classes change… Don't change your app's functionality based on the space it occupies. However, you can change the amount of functionality that's visible onscreen as the amount of space changes. Consider taking advantage of larger spaces to switch from a tab bar to a sidebar or expose functionality that might otherwise be grouped into an overflow menu."

**Toolbars, navigation bar, back and large titles** ([HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars); the former "Navigation bars" page now redirects here)
- "In iOS, a navigation-specific toolbar is sometimes called a navigation bar."
- "Use the standard Back and Close buttons… Prefer the standard symbols for each, and don't use a text label that says Back or Close."
- iOS: "Use a large title to help people stay oriented as they navigate and scroll. By default, a large title transitions to a standard title as people begin scrolling… and transitions back to large when people scroll to the top."
- On titles: "keep the title under 15 characters long". "Don't title windows with your app name."
- iOS: "Prioritize only the most important items… Create a More menu to include additional items."
- "Keep consistent groupings and placement across platforms." On macOS, "Make every toolbar item available as a command in the menu bar."

**Search** ([HIG Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields))
- iOS entry points: "As a tab in a tab bar", "In a toolbar at the bottom or top of the screen", "Directly inline with content". "Place search at the bottom if there's room."
- On inline search: "Place search as an inline field when its position alongside the content it searches strengthens that relationship… although the main search in the Music app is a tab, people can navigate to their library and use an inline search field to filter their songs and albums."
- On scope bars: "Use a scope bar to filter among clearly defined search categories… in Mail on iPhone, a scope bar helps people move from searching their entire mailbox to just the specific mailbox they're viewing." Also: "Default to a broader scope and let people refine it as they need."
- On tokens: "Use tokens to filter by common search terms or items… Consider pairing tokens with search suggestions."
- iPadOS and macOS: "If your app is available on both iPad and Mac, try to keep the search experience as consistent as possible." For compact iPad windows, "Notes and Mail place search above the column for the content list."

**WWDC24 "Elevate your tab and sidebar experience in iPadOS"** ([Apple, WWDC24 session 10147](https://developer.apple.com/videos/play/wwdc2024/10147/))
- "Tab bars show top-level sections of your app, and sidebars can optionally surface more sections of the same app hierarchy."
- "Adopting the tab bar and sidebar is great for content-focused apps with rich hierarchies."
- "Tabs should be consistent between iPhone and iPad to allow people to navigate easily no matter what device they are using."
- "Avoid adding too many tabs."
- Sidebar sections (TabSection or UITabGroup) can carry dynamic, user-created children such as collections and playlists, and can have section actions such as "creating a new Station in Podcasts". On macOS Sequoia the same TabView adopts the standard Mac sidebar.

**Apple's apps**
- Files: on iPhone, "tap Browse at the bottom of the screen" and then pick a location from the Locations list. On iPad, "tap an item in the Browse sidebar". The sidebar is editable to hide locations. So the iPad sidebar becomes a root list inside a tab on iPhone. — [Apple Support, Files on iPad](https://support.apple.com/guide/ipad/view-files-and-folders-ipad49b77901/14.0/ipados); [Find files on iPhone or iPad](https://support.apple.com/102570)
- Music: search is a tab, and Library has its own inline filter field (HIG quote above). A user-chosen playlist can be pinned as a tab on iPad. — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)

### Inferences
- The Apple model for a library app is "same sections, different chrome". On phones, a few top-level tabs; each tab holds a navigation stack (root list, then collection, then item) with large titles and a standard back chevron. On iPad and Mac, the same sections plus user collections appear in a sidebar, and the levels below show as split-view columns. The desktop sidebar's collection groups (shelves, saved searches) become rows on a phone tab's root list, as Files' Locations list does.
- The "≤2 levels in a sidebar, deeper goes into a content column" rule matches a library: Sidebar (Authors) → content list (author's books) → detail. On a phone that becomes three pushes in one stack.
- From my own (unverified) knowledge of Apple Books and Music on iPhone, not checked against a 2026 source: Books uses tabs (Home, Library, Book Store, Audiobooks, Search). Library holds a "Collections" drill-down, and Mac Books uses a sidebar for the same collections. This is a direct precedent for a desktop sidebar becoming a phone Library tab with a collections list.
- "Keep functionality the same as size classes change" argues against a reduced, read-only phone feature set. Actions can move into More menus or sheets.

### Gaps
- I did not fetch a 2026 description of the Books, Photos or Music navigation structures on iPhone, iPad and Mac. Treat the Books/Music descriptions in Inferences as unverified.
- The HIG pages carry 2026 change logs, but some guidance was reworded for Liquid Glass (iOS 26). Exact compact-width behaviour of `sidebarAdaptable` (on iPhone it shows as a tab bar) is from developer docs I did not quote.

## 3. Material Design 3: navigation bar, rail, drawer across window size classes; top app bar

### Takeaway
Material's adaptive rule: a bottom navigation bar on compact width and a navigation rail on medium/expanded. Material 3 Expressive (2025) deprecates the navigation drawer in favour of a collapsible/expandable rail. The destination set stays the same across all three forms.

### Cited Findings
- "In compact windows, such as a standard phone display, the destinations are typically displayed in a navigation bar at the bottom of the window. In an expanded window… a navigation rail alongside the app is usually a better choice." — [Android Developers, "Build adaptive navigation"](https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation)
- `NavigationSuiteScaffold` shows a "Navigation bar if the width or height is compact" and a "Navigation rail for everything else". It changes the navigation UI dynamically when the window resizes at runtime. "The destination UI is used across navigation bars, rails, and drawers." Apps may override it, e.g. a permanent drawer for expanded widths. — [same](https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation)
- Material 3 Expressive (May 2025): the "navigation drawer is being deprecated in the Material 3 expressive update." Google points apps to the navigation rail in collapsed and expanded configurations. — [9to5Google, 2025-05-14](https://9to5google.com/2025/05/14/material-3-expressive-navigation/). The same point appears in SAP's Fiori for Android docs on M3 components ([SAP Fiori, navigation drawer usage](https://www.sap.com/design-system/fiori-design-android/v26-4/components/m3-standard-components/navigation-drawer/usage)), which also say the expanded rail can be standard or modal.

### Inferences
- Material and Apple agree: a small fixed set of top-level destinations, a bottom bar on phones, and a side rail or sidebar on wide screens. Both deprioritise the hamburger drawer. This converges with NN/g's discoverability data.

### Gaps
- m3.material.io renders client-side, so I could not quote Material's own guidance on destination counts (commonly stated as 3–5 for the bar) or on top app bar back/up. Treat those as unverified here.
- I did not confirm Google's exact deprecation wording on m3.material.io; the sources are a news report and a third-party design system.

## 4. Mobile-first vs desktop-first for productivity software; one IA across devices

### Takeaway
"Mobile first" (Wroblewski, 2009) is a prioritisation discipline, not a requirement that the phone layout drive the desktop. NN/g's 2023 research shows that scaling mobile-first layouts up to desktop harms usability ("content dispersion") and recommends adaptive designs. The platform vendors converge on one information architecture with chrome that adapts per size class.

### Cited Findings
- Wroblewski on mobile first: "There simply isn't room in a 320 by 480 pixel screen for extraneous, unnecessary elements." Constraints force teams to prioritise key tasks and data. — [LukeW, "Mobile First", 2009-11-03](https://www.lukew.com/ff/entry.asp?933=)
- NN/g defines "content dispersion" as what "occurs when the content of a responsive webpage appears overly large and stretched out on large laptop or desktop screens". It is driven by mobile-first design, minimalism and large images, and it raises cognitive load and interaction cost. The findings are qualitative (13 usability sessions). Recommendations: limit accordions and other mobile-specific patterns on desktop and use adaptive designs instead; keep related content in the same viewport. — [NN/g, Flaherty, Neusesser & Chitale, "The Negative Impact of Mobile-First Web Design on Desktop", 2023-10-13](https://www.nngroup.com/articles/content-dispersion/)
- Apple: "Keep functionality the same as size classes change… you can change the amount of functionality that's visible onscreen." — [HIG Layout](https://developer.apple.com/design/human-interface-guidelines/layout). "Tabs should be consistent between iPhone and iPad." — [WWDC24 10147](https://developer.apple.com/videos/play/wwdc2024/10147/). "Keep consistent groupings and placement across platforms." — [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- Google: one destination set rendered as a bar, rail or drawer according to window size class. — [Android Developers](https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation)
- Practitioner opinion, not research: complex, data-heavy apps (enterprise and CRM) are said to suit desktop-first. — [LogRocket blog](https://blog.logrocket.com/ux-design/why-build-mobile-first-ux-design) (search snippet only; low evidentiary weight)

### Inferences
- For a Mac-first library manager, the evidence supports keeping the desktop IA canonical and adapting the chrome for phones, not redesigning mobile-first. The same sections, objects and names keep users' mental model, and the sidebar becomes tabs plus root lists. Wroblewski's lesson still applies as a priority filter: decide which 3–5 destinations and which actions earn phone-level visibility.
- "Same IA, different chrome" is the explicit model of Apple's sidebarAdaptable tab view and Google's NavigationSuiteScaffold. Both are fed the same destination list and render it differently by width.

### Gaps
- I found no controlled study on keeping one mental model across devices for productivity software. The support here is platform guidance plus NN/g's qualitative content-dispersion work.

## 5. Breadcrumbs, path bars, segmented controls and deep hierarchies on small screens

### Takeaway
All of these break on narrow widths in predictable ways. Breadcrumbs crowd and wrap, tabs and segments overflow into carousels that hide options, and deep hierarchies add a back-trip per level. The documented remedies are a parent-only back link, few short-labelled segments (or accordions/menus), and capping the levels exposed at once.

### Cited Findings
- Breadcrumbs: shorten to the last level(s) or a single up-link; no wrapping; at least 1 cm tap targets. — [NN/g Breadcrumbs](https://www.nngroup.com/articles/breadcrumbs/)
- Tabs: overflow turns tab lists into carousels with poor discoverability. "The fewer tabs, the better." Prefer accordions on mobile. — [NN/g Tabs, Used Right](https://www.nngroup.com/articles/tabs-used-right/)
- Apple: "Avoid overflow tabs", show "no more than two levels of hierarchy in a sidebar", and multiple panes in compact width cause "wrapping or truncating". — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars); [HIG Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars); [HIG Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- Hub/drill-down hierarchies cost "an extra step (back to the hub) for each use of the navigation". — [NN/g primer](https://www.nngroup.com/articles/mobile-navigation-patterns/)
- Applied-filter rows on mobile fit only a few chips per line; use a horizontal scroll with clear truncation, or stacked rows with "See all". — [Baymard](https://baymard.com/blog/how-to-design-applied-filters)

### Inferences
- A desktop path bar such as Library › Authors › Name › Book becomes on a phone a large title ("Name") with a back chevron labelled with the parent ("Authors"). That is the standard iOS stack and NN/g's single up-link.
- Desktop segmented view switchers (grid/list/columns) and sort controls with more than 2–3 options should move into a toolbar menu on phones rather than a squeezed segmented control. This rests on NN/g's tab overflow findings and the HIG's More-menu guidance. I found no source specific to segmented controls.

### Gaps
- No source I read addresses segmented controls on mobile directly (NN/g's tabs article explicitly omits them; the HIG segmented-controls page was not fetched).
- I found no primary research on path bars (Finder-style) on mobile beyond the breadcrumb guidance.
