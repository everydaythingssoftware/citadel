import { Link, useNavigate } from "@tanstack/react-router";
import type { FacetAuthor } from "@/bindings";
import clsx from "clsx";
import {
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { FilterPopover } from "@/components/organisms/FilterPopover";
import { PageHeader } from "@/components/organisms/frame/PageHeader";
import {
	AlertDialog,
	Button,
	Chip,
	ContextMenu,
	PullDownButton,
	Sheet,
	TextInput,
} from "@/components/ui";
import { findRowCount } from "@/lib/book-count";
import {
	ALL_BOOKS_FILTER,
	BOOK_PAGE_SIZE,
	type BookGridFilter,
	samePlace,
	serializeBookFilter,
	shownBookItems,
} from "@/lib/book-page-cache";
import {
	type ActiveFilters,
	type FilterToggle,
	activeFilterNames,
	filterSections,
	filtersOn,
	filterKey,
	findRowChips,
	quickFilters,
	rankFilters,
	turnsOn,
} from "@/lib/filter-chips";
import { useBookFacets } from "@/lib/hooks/use-book-facets";
import { useBookGridInteraction } from "@/lib/hooks/use-book-grid-interaction";
import {
	useBookDetails,
	useBookSelection,
	useBookSelectionSync,
} from "@/lib/hooks/use-book-selection";
import { PHONE_QUERY, useMediaQuery } from "@/lib/hooks/use-breakpoint";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { useDeleteBooksDialog } from "@/lib/hooks/use-delete-books-dialog";
import { useEntryScroll } from "@/lib/hooks/use-entry-scroll";
import { HEADER_SCROLLER } from "@/lib/hooks/use-header-collapse";
import { useLibraryKeymap } from "@/lib/hooks/use-library-keymap";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import { type OpenShelf, useOpenShelf } from "@/lib/hooks/use-open-shelf";
import { useShownEntryKey } from "@/lib/hooks/use-shown-entry-key";
import { SCROLL_REGION, scrollRegionAttributes } from "@/lib/navigation";
import { toggleValue } from "@/lib/navigation/location";
import { none, type Option, some } from "@/lib/option";
import { type SeriesShelf, seriesShelves } from "@/lib/series-shelves";
import {
	type BookRouteFilters,
	deepLinkClearsQuery,
	hasRouteFilters,
	routeFiltersToShelf,
	routePlace,
	routeValues,
	type ShownView,
	shelfHoldsPlace,
	shelfMatchesRoute,
	shelfRouteFilters,
} from "@/lib/shelves";
import {
	macSortMenu,
	SERIES_ORDER,
	type SeriesOrder,
	type SortSelection,
	sortButtonValue,
	sortDescription,
	viewOptionEntries,
} from "@/lib/sort-menu";
import { closeBookDetails } from "@/stores/book-selection/store";
import {
	useAuthors,
	useBookCache,
	useLibraryActions,
	useLibraryReady,
	useLibraryTotal,
	usePublishers,
	useSeriesList,
	useStaleBookSnapshot,
	useTags,
} from "@/stores/library/store";
import { librarySearchInput } from "@/stores/library-view/search";
import { useBookDisplay } from "@/stores/library-view/book-display";
import { filterUseNow, useFilterUse } from "@/stores/library-view/filter-use";
import { useViewTags } from "@/stores/library-view/view-tags";
import {
	type LibraryBookSortOrderKey,
	NO_VIEW_FILTERS,
	useLibraryView,
} from "@/stores/library-view/store";
import {
	setShelfSheetOpen,
	useMenuRequests,
} from "@/stores/menu-requests/store";
import { createSmartShelf, updateSmartShelf } from "@/stores/settings/actions";
import { useSettings } from "@/stores/settings/store";
import { BookGrid, type BookGridHandle } from "../molecules/BookGrid";
import { useLibraryContentEdge } from "@/lib/hooks/use-content-inset";
import { EmptyLibrary, EmptyState } from "../molecules/EmptyState";
import { SeriesShelves } from "../molecules/SeriesShelves";
import { BookDetailsDrawer } from "../organisms/BookDrawer";
import styles from "./Books.module.css";

interface BookSearchOptions {
	/**
	 * The authors, series, tags and publishers the page shows; every one
	 * must match. Its first author, or else its first series, is the place.
	 */
	route: BookRouteFilters;
}

/** The grid filter's lists, from the route's. */
const gridLists = (
	route: BookRouteFilters,
): Pick<
	BookGridFilter,
	"authorIds" | "seriesIds" | "tagIds" | "publisherIds"
> => ({
	authorIds: routeValues(route, "authors"),
	seriesIds: routeValues(route, "series"),
	tagIds: routeValues(route, "tags"),
	publisherIds: routeValues(route, "publishers"),
});

/** The list with a value added, or taken out if it is there. */
const toggled = (list: readonly string[], value: string): string[] =>
	list.includes(value)
		? list.filter((entry) => entry !== value)
		: [...list, value];

/** An updated shelf drops its one-of-each fields, now kept as lists. */
const SHELF_LEGACY_CLEARED = {
	language: undefined,
	format: undefined,
	authorId: undefined,
	seriesId: undefined,
	tagId: undefined,
	publisherId: undefined,
} as const;

/**
 * How long the search text must sit still before it becomes a new paged
 * cache key (each distinct key costs backend fetches). The field itself
 * stays instant; only the query is debounced.
 */
const QUERY_DEBOUNCE_MS = 200;

export const Books = ({ route: routeFilters }: BookSearchOptions) => {
	// The page is about its place; every other value narrows it.
	const place = routePlace(routeFilters);
	const author_id = place?.kind === "author" ? place.id : undefined;
	const series_id = place?.kind === "series" ? place.id : undefined;
	const authorIds = routeValues(routeFilters, "authors");
	const seriesIds = routeValues(routeFilters, "series");
	const tagIds = routeValues(routeFilters, "tags");
	const publisherIds = routeValues(routeFilters, "publishers");
	// Stands for the route in effects: a new object on every render.
	const routeKey = JSON.stringify(routeFilters);
	const query = useLibraryView((s) => s.query);
	const sortOrder = useLibraryView((s) => s.sortOrder);
	const hideRead = useLibraryView((s) => s.hideRead);
	const setQuery = useLibraryView((s) => s.setQuery);
	const setSortOrder = useLibraryView((s) => s.setSortOrder);
	const setHideRead = useLibraryView((s) => s.setHideRead);
	const languages = useLibraryView((s) => s.languages);
	const formats = useLibraryView((s) => s.formats);
	const sequence = useLibraryView((s) => s.sequence);
	const readState = useLibraryView((s) => s.readState);
	const setFilters = useLibraryView((s) => s.setFilters);
	const authorSeriesOrder = useLibraryView((s) => s.authorSeriesOrder);
	const setAuthorSeriesOrder = useLibraryView((s) => s.setAuthorSeriesOrder);
	const seriesPageOrder = useLibraryView((s) => s.seriesPageOrder);
	const setSeriesPageOrder = useLibraryView((s) => s.setSeriesPageOrder);
	// An author's page shelves their books by series, and a series reads in
	// series order, unless sorted otherwise.
	const bySeries =
		series_id !== undefined
			? seriesPageOrder
			: author_id !== undefined && authorSeriesOrder;
	const authorShelves = bySeries && series_id === undefined;

	// An author, series, tag or publisher link promises "those books in one
	// click", so a text query from before the click must not keep filtering
	// the results.
	// The exception is arriving through a shelf saved from that very view: its
	// query is part of the shelf and must survive.
	useEffect(() => {
		const route = JSON.parse(routeKey) as BookRouteFilters;
		const { activeShelfId } = useLibraryView.getState();
		const shelf = useSettings
			.getState()
			.smartShelves.find((candidate) => candidate.id === activeShelfId);
		if (deepLinkClearsQuery(route, shelf?.filter)) setQuery("");
	}, [routeKey, setQuery]);

	// Opening the page on a shelf whose place it shows, but not its filters
	// (a relaunch on a bare route), shows the shelf as saved.
	const navigateOnEntry = useNavigate();
	// biome-ignore lint/correctness/useExhaustiveDependencies: only on entry; later route changes edit the shelf.
	useEffect(() => {
		const { activeShelfId } = useLibraryView.getState();
		const shelf = useSettings
			.getState()
			.smartShelves.find((candidate) => candidate.id === activeShelfId);
		const route = routeFilters;
		if (
			shelf !== undefined &&
			shelfHoldsPlace(shelf.filter, route) &&
			!shelfMatchesRoute(shelf.filter, route)
		)
			void navigateOnEntry({
				to: "/",
				search: shelfRouteFilters(shelf.filter),
				replace: true,
			});
	}, []);

	const actions = useLibraryActions();
	const libraryReady = useLibraryReady();
	const cache = useBookCache();
	const lastSnapshot = useStaleBookSnapshot();
	const libraryTotal = useLibraryTotal();
	const tags = useTags();
	const publishers = usePublishers();

	const debouncedQuery = useDebouncedValue(query, QUERY_DEBOUNCE_MS);
	const filter = useMemo<BookGridFilter>(
		() => ({
			text: debouncedQuery,
			...gridLists(JSON.parse(routeKey) as BookRouteFilters),
			hideRead,
			languages,
			formats,
			sequence,
			readState,
			sortOrder,
			bySeries,
		}),
		[
			languages,
			formats,
			sequence,
			readState,
			bySeries,
			debouncedQuery,
			routeKey,
			hideRead,
			sortOrder,
		],
	);
	// Books from before stand in while new ones load, but only another view
	// of the same place: another place's would land in the wrong layout.
	const staleSnapshot =
		lastSnapshot !== null &&
		samePlace(lastSnapshot.key, serializeBookFilter(filter))
			? lastSnapshot
			: null;

	useEffect(() => {
		if (!libraryReady) return;
		actions.setBookFilter(filter);
	}, [libraryReady, filter, actions]);

	// Fetch one page beyond each edge of the rendered window so fast scrolling
	// lands on loaded rows instead of placeholder covers. pagesCoveringRange
	// clamps to the real bounds, so over-asking at the edges is free.
	const ensureRangePadded = useCallback(
		(start: number, end: number) => {
			void actions.ensureBookRange(
				start - BOOK_PAGE_SIZE,
				end + BOOK_PAGE_SIZE,
			);
		},
		[actions],
	);

	// The grid's last reported viewport; pages covering it are (re)fetched
	// whenever the cache key or generation moves (filter change, mutation).
	const lastRangeRef = useRef({ start: 0, end: 0 });
	// biome-ignore lint/correctness/useExhaustiveDependencies: cache.key/cache.generation are triggers — a new filter or an invalidation must refetch the pages behind the current viewport.
	useEffect(() => {
		if (!libraryReady) return;
		const { start, end } = lastRangeRef.current;
		ensureRangePadded(start, end);
	}, [libraryReady, cache.key, cache.generation, ensureRangePadded]);

	const onVisibleRangeChange = useCallback(
		(start: number, end: number) => {
			lastRangeRef.current = { start, end };
			ensureRangePadded(start, end);
		},
		[ensureRangePadded],
	);

	// Stale-while-revalidate: while the new query's first page is in flight
	// (cache.total === null), show the previous snapshot so the grid never
	// blanks. Once the new query resolves, live cache takes over.
	const queryResolved = cache.total !== null;
	const shownBooks = useMemo(
		() => shownBookItems(cache, staleSnapshot),
		[cache, staleSnapshot],
	);
	// An author by series, or a series: shelves in series order, with gaps.
	// Both are fetched whole, so every book is here to place.
	const seriesList = useSeriesList();
	const authors = useAuthors();
	const shelves = useMemo(() => {
		const loaded = shownBooks.filter((book) => book !== undefined);
		if (authorShelves) return some(seriesShelves(loaded));
		if (series_id === undefined || !bySeries) return none<SeriesShelf[]>();
		const name =
			seriesList?.find((entry) => entry.id === series_id)?.name ?? "";
		return some([
			{
				key: `series:${series_id}`,
				series: name,
				books: loaded,
			},
		]);
	}, [shownBooks, authorShelves, bySeries, series_id, seriesList]);
	// Selection and the keyboard count books in the order they show.
	const books = useMemo(
		() =>
			shelves.isSome
				? shelves.value.flatMap((shelf) => shelf.books)
				: shownBooks,
		[shelves, shownBooks],
	);
	const total = queryResolved ? cache.total : (staleSnapshot?.total ?? 0);

	// True loading = no resolved data at all (fresh library open, no stale
	// snapshot to show). During a search transition we are "searching", not
	// "loading" — the stale grid stays visible.
	const loading = !libraryReady || (!queryResolved && staleSnapshot === null);
	// Dimming hint shown over the stale grid while the new query fetches.
	const isSearching = libraryReady && !queryResolved && staleSnapshot !== null;

	const navigate = useNavigate();

	// Tag and publisher lists load lazily; a deep link straight into a
	// filtered view still needs the name for its token.
	useEffect(() => {
		if (!libraryReady) return;
		// The Filter menu lists the most used tags.
		if (tags === null) {
			void actions.loadTags();
		}
		if (publisherIds.length > 0 && publishers === null) {
			void actions.loadPublishers();
		}
	}, [libraryReady, publisherIds.length, tags, publishers, actions]);

	const details = useBookDetails(books);

	// Coming Back to this entry finds the selection and details as left.
	const entryKey = useShownEntryKey("/");
	useBookSelectionSync({
		books,
		resetKey: cache.key,
		viewKey: serializeBookFilter(filter),
		entryKey,
	});
	const { selectedCount, isSelected } = useBookSelection();
	const grid = useBookGridInteraction(books);

	const searchInputRef = librarySearchInput;
	const gridContainerRef = useRef<HTMLDivElement>(null);
	// Filled in by the virtualized BookGrid; lets keyboard selection scroll
	// rows into view even when their cards are not mounted.
	const gridHandleRef = useRef<BookGridHandle | null>(null);

	// Back returns the grid to where it was left; a new search, filter or
	// sort starts at the top. Generation bumps from same-key invalidations
	// (a mutation) share the key, so they keep the scroll.
	const { startOffset: gridStartOffset } = useEntryScroll({
		region: SCROLL_REGION.libraryGrid,
		elementRef: gridContainerRef,
		viewKey: cache.key,
		viewReady: queryResolved && cache.key === serializeBookFilter(filter),
		content: books,
	});

	// Reset scroll to top on a library flip: the flip swaps in a new
	// generation under the SAME filter key, so the reset above never fires
	// and the old offset would show placeholders below the incoming page 0.
	// The flip hook's layout effect lands before the generation-triggered
	// refetch above reads lastRangeRef (refetch the top viewport, not the
	// stale one).
	useOnLibraryFlip(
		useCallback(() => {
			if (gridContainerRef.current) {
				gridContainerRef.current.scrollTop = 0;
			}
			lastRangeRef.current = { start: 0, end: 0 };
		}, []),
	);

	// Edit > Find (⌘F): focus the search, once the page shows.
	const findPending = useMenuRequests((s) => s.findPending);
	useEffect(() => {
		if (!findPending) return;
		useMenuRequests.setState({ findPending: false });
		closeBookDetails();
		searchInputRef.current?.focus();
		searchInputRef.current?.select();
	}, [findPending]);

	useLibraryKeymap({
		books,
		drawerOpened: details.open,
		searchInputRef,
		gridContainerRef,
		gridRef: gridHandleRef,
		onClearSearch: () => setQuery(""),
	});

	// A genuinely empty library (including first-run with the bundled library)
	// teaches the two ways to populate it; an empty result against a non-empty
	// library is a zero-result filter.
	const emptyLibrary = !loading && (libraryTotal ?? 0) === 0;
	// Only show the zero-result state once the active query has resolved to 0
	// results — never transiently while a new search is still in flight.
	const noMatches =
		!loading && queryResolved && total === 0 && (libraryTotal ?? 0) > 0;
	const showGrid = !emptyLibrary && !noMatches;
	const regionProps = {
		ref: gridContainerRef,
		...scrollRegionAttributes(SCROLL_REGION.libraryGrid),
		...HEADER_SCROLLER,
		style: { outline: "none" },
		className: clsx(
			styles.gridArea,
			"ctd-scroller",
			isSearching && styles.gridAreaSearching,
		),
	};
	const trimmedQuery = query.trim();

	const openShelf = useOpenShelf();
	const seriesOrder: SeriesOrder =
		series_id !== undefined || author_id !== undefined
			? bySeries
				? SERIES_ORDER.on
				: SERIES_ORDER.off
			: SERIES_ORDER.none;
	const setPlaceSeriesOrder =
		series_id !== undefined ? setSeriesPageOrder : setAuthorSeriesOrder;
	const onSort = (selection: SortSelection) => {
		if (selection === "series") {
			setPlaceSeriesOrder(true);
			return;
		}
		if (seriesOrder !== SERIES_ORDER.none) setPlaceSeriesOrder(false);
		setSortOrder(selection);
	};
	const display = useBookDisplay();
	const sortMenu = () => [...macSortMenu(sortOrder, seriesOrder, onSort)];
	const viewMenu = () =>
		viewOptionEntries(display, display.toggle, shelves.isSome);

	const facets = useBookFacets(filter);
	// The place before any filter or search: its quick language chip, and a
	// series' authors for its trail and byline, hold still while those change.
	const placeOnly = useMemo<BookGridFilter>(
		() => ({
			...ALL_BOOKS_FILTER,
			authorIds: author_id === undefined ? [] : [author_id],
			seriesIds: series_id === undefined ? [] : [series_id],
		}),
		[author_id, series_id],
	);
	const placeFacets = useBookFacets(placeOnly);
	// The quick chips: the filters used most, ranked once per
	// visit to a place, so it never changes under the pointer; leaving and
	// coming back, or the next launch, picks it again.
	const libraryId = useLibrarySelection().activeLibrary?.id;
	const recordFilterUse = useFilterUse((s) => s.record);
	// biome-ignore lint/correctness/useExhaustiveDependencies: ranked again only on a new visit
	const rankedFilters = useMemo(
		() => rankFilters(filterUseNow(libraryId)),
		[libraryId, author_id, series_id],
	);
	const quick = quickFilters(
		rankedFilters,
		placeFacets,
		series_id !== undefined,
	);
	// A quick tag chip that is on stands for its route chip, so that one
	// isn't shown twice.
	const quickTagChips = quick.flatMap((toggle) => {
		if (toggle.kind !== "tag" || !tagIds.includes(toggle.id)) return [];
		const name = placeFacets?.tags.find((tag) => tag.id === toggle.id)?.name;
		return name === undefined ? [] : [{ scope: "Tag", text: name }];
	});
	// A tag reached from the find field or a tag's page counts as a use too,
	// once, as it arrives.
	const countedTags = useRef<readonly number[]>([]);
	useEffect(() => {
		if (libraryId === undefined) return;
		const ids = (JSON.parse(routeKey) as BookRouteFilters).tags ?? [];
		for (const id of ids)
			if (!countedTags.current.includes(id))
				recordFilterUse(libraryId, filterKey({ kind: "tag", id }));
		countedTags.current = ids;
	}, [routeKey, libraryId, recordFilterUse]);
	const seriesAuthorFacets =
		series_id === undefined ? [] : (placeFacets?.authors ?? []);
	const soleAuthor =
		seriesAuthorFacets.length === 1 ? seriesAuthorFacets[0] : undefined;
	const setViewTags = useViewTags((s) => s.setTags);
	useEffect(() => {
		setViewTags(facets?.tags ?? []);
	}, [facets, setViewTags]);
	useEffect(() => () => setViewTags([]), [setViewTags]);
	const phone = useMediaQuery(PHONE_QUERY);
	const active: ActiveFilters = {
		hideRead,
		readState,
		sequence,
		languages,
		formats,
		tagIds,
	};
	const onToggleFilter = (toggle: FilterToggle) => {
		// Tags count as they arrive in the route, above.
		if (
			toggle.kind !== "tag" &&
			libraryId !== undefined &&
			turnsOn(toggle, active)
		)
			recordFilterUse(libraryId, filterKey(toggle));
		switch (toggle.kind) {
			// Unread and Read exclude each other: both on would show nothing.
			case "unread":
				if (!hideRead && readState === "Read") setFilters({ readState: null });
				setHideRead(!hideRead);
				return;
			case "read":
				if (readState !== "Read" && hideRead) setHideRead(false);
				setFilters({ readState: readState === "Read" ? null : "Read" });
				return;
			case "sequence":
				setFilters({
					sequence: sequence === toggle.value ? null : toggle.value,
				});
				return;
			case "language":
				setFilters({ languages: toggled(languages, toggle.value) });
				return;
			case "format":
				setFilters({ formats: toggled(formats, toggle.value) });
				return;
			case "tag":
				void navigate({
					to: "/",
					search: toggleValue(routeFilters, { kind: "tags", id: toggle.id }),
				});
		}
	};
	// Every filter but the place: clearing them stays on its author or series.
	const placeRoute: BookRouteFilters =
		author_id !== undefined
			? { authors: [author_id] }
			: series_id !== undefined
				? { series: [series_id] }
				: {};
	const routeFiltersOn =
		authorIds.length +
		seriesIds.length +
		tagIds.length +
		publisherIds.length -
		(place === undefined ? 0 : 1);
	const onClearFilters = () => {
		setHideRead(false);
		setFilters(NO_VIEW_FILTERS);
		if (routeFiltersOn > 0) void navigate({ to: "/", search: placeRoute });
	};

	const placeTotal =
		author_id !== undefined
			? (authors?.find((author) => author.id === author_id)?.book_count ?? null)
			: series_id !== undefined
				? (seriesList?.find((entry) => entry.id === series_id)?.book_count ??
					null)
				: libraryTotal;
	const findCount = findRowCount({
		loading,
		total,
		of: placeTotal,
		narrowed:
			filtersOn(active) > 0 ||
			routeFiltersOn > tagIds.length ||
			trimmedQuery.length > 0,
		selectedCount,
	});

	return (
		<div className={styles.page} data-owns-scroll>
			<PageHeader
				quiet={author_id !== undefined}
				trail={
					soleAuthor === undefined
						? undefined
						: [
								{ label: "Authors", to: "/authors" },
								{
									label: soleAuthor.name,
									to: "/",
									search: { authors: [soleAuthor.id] },
								},
							]
				}
				subtitle={
					seriesAuthorFacets.length > 1 ? (
						<SeriesByline authors={seriesAuthorFacets} />
					) : undefined
				}
				filter={
					<FilterPopover
						sections={filterSections(facets, active, series_id !== undefined)}
						on={filtersOn(active) + routeFiltersOn - tagIds.length}
						total={facets?.total ?? null}
						onToggle={onToggleFilter}
						onClear={onClearFilters}
						phone={phone}
					/>
				}
				shownAsChips={quickTagChips}
				chips={findRowChips(facets, active, quick)
					// An author page keeps its find row quiet: filters show once on.
					.filter((option) => author_id === undefined || option.on)
					.map((option) => (
						<Chip
							key={option.key}
							label={option.label}
							pressed={option.on}
							count={option.count ?? undefined}
							onToggle={() => onToggleFilter(option.toggle)}
						/>
					))}
				controls={
					<>
						<span className={styles.findCount} aria-live="polite">
							{findCount}
						</span>
						<ShelfActions
							openShelf={openShelf}
							shown={{
								query,
								sortOrder,
								hideRead,
								languages,
								formats,
								sequence,
								readState,
								route: routeFilters,
							}}
						/>
						<PullDownButton
							label={
								<>
									<span className={styles.sortLead}>Sort</span>{" "}
									{sortButtonValue(sortOrder, seriesOrder)}
								</>
							}
							menuLabel="Sort by"
							items={sortMenu}
						/>
						<PullDownButton
							label="View"
							menuLabel="View options"
							items={viewMenu}
						/>
					</>
				}
			/>
			<SaveAsShelfSheet
				query={query}
				sortOrder={sortOrder}
				hideRead={hideRead}
				routeFilters={routeFilters}
			/>
			{showGrid ? (
				// The scroll region is the listbox VoiceOver reads: it keeps focus
				// while arrows move the cursor (aria-activedescendant), since the
				// virtualized cards come and go. Its keys live in use-library-keymap.
				<div
					{...regionProps}
					role="listbox"
					aria-label="Books"
					aria-multiselectable
					aria-activedescendant={grid.activeDescendant}
					tabIndex={0}
					onClick={grid.onBackgroundClick}
					onKeyDown={grid.onGridKeyDown}
				>
					{shelves.isSome ? (
						<SeriesShelves
							shelves={shelves.value}
							headings={authorShelves}
							seriesIdOf={(name) =>
								seriesList?.find((entry) => entry.name === name)?.id
							}
							bookActions={grid.bookActions}
							isSelected={isSelected}
							handleRef={gridHandleRef}
						/>
					) : (
						<BookGrid
							bookList={books}
							loading={loading}
							bookActions={grid.bookActions}
							isSelected={isSelected}
							scrollElementRef={gridContainerRef}
							initialScrollOffset={gridStartOffset}
							resultKey={`${cache.key}:${queryResolved}`}
							handleRef={gridHandleRef}
							onVisibleRangeChange={onVisibleRangeChange}
						/>
					)}
				</div>
			) : (
				<div {...regionProps} tabIndex={-1}>
					{emptyLibrary ? (
						<EmptyLibrary />
					) : trimmedQuery.length > 0 ? (
						<EmptyState
							art="search"
							title={`No books match “${trimmedQuery}”`}
							description="Search looks at titles and authors. Check the spelling, or try fewer words."
						>
							<Button variant="default" onClick={() => setQuery("")}>
								Clear search
							</Button>
						</EmptyState>
					) : (
						<EmptyState
							title="No books match these filters"
							description={
								author_id !== undefined || series_id !== undefined
									? "Every book here is filtered out. Clear the filters to see them all."
									: "Every book is filtered out. Clear the filters to see the whole library."
							}
						>
							{/* Stays where it is: clearing filters shouldn't leave the
							    author or series too. */}
							<Button variant="default" onClick={onClearFilters}>
								Clear filters
							</Button>
						</EmptyState>
					)}
				</div>
			)}
			{/* With no grid to set it, the page keeps the grid's content edge,
			    so the header doesn't jump when nothing matches. */}
			{!showGrid && <ContentEdge regionRef={gridContainerRef} />}
			<BookDetailsDrawer
				book={details.book}
				open={details.open}
				onClose={closeBookDetails}
				returnFocusRef={gridContainerRef}
				className={styles.drawer}
			/>
			<ContextMenu
				menu={grid.menu.menu}
				returnFocusRef={gridContainerRef}
				onClose={grid.menu.close}
			/>
			<DeleteBooksDialogs />
		</div>
	);
};

interface ShelfActionsProps {
	openShelf: Option<OpenShelf>;
	shown: ShownView;
}

/**
 * On a changed shelf, Revert and Update shelf; nothing is saved until one
 * is chosen. A new shelf is saved from the sidebar's plus.
 */
const ShelfActions = ({ openShelf, shown }: ShelfActionsProps) => {
	const navigate = useNavigate();
	const applyShelf = useLibraryView((s) => s.applyShelf);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	if (openShelf.isSome) {
		const { shelf, edited } = openShelf.value;
		if (!edited) return null;
		return (
			<>
				<Button
					variant="subtle"
					className={styles.shelfAction}
					onClick={() => {
						applyShelf(shelf);
						void navigate({ to: "/", search: shelfRouteFilters(shelf.filter) });
					}}
				>
					Revert
				</Button>
				<Button
					variant="default"
					className={styles.shelfAction}
					onClick={() =>
						void updateSmartShelf(shelf.id, {
							query: shown.query,
							sortOrder: shown.sortOrder,
							hideRead: shown.hideRead,
							languages: shown.languages ?? [],
							formats: shown.formats ?? [],
							sequence: shown.sequence ?? null,
							readState: shown.readState ?? null,
							...SHELF_LEGACY_CLEARED,
							...routeFiltersToShelf(shown.route, libraryId),
						})
					}
				>
					Update shelf
				</Button>
			</>
		);
	}
	return null;
};

/** "Delete 2 books?" and, when files stayed behind, what to do about them. */
const ContentEdge = ({
	regionRef,
}: {
	regionRef: RefObject<HTMLElement | null>;
}) => {
	useLibraryContentEdge(regionRef);
	return null;
};

/** "by Ursula K. Le Guin" under a series' name, each author a link. */
/** Who wrote a series with more than one author: "by A and B". */
const SeriesByline = ({ authors }: { authors: FacetAuthor[] }) => (
	<span className={styles.byline}>
		by{" "}
		{authors.slice(0, 2).map((author, index) => (
			<span key={author.id}>
				{index > 0 && " and "}
				<Link to="/" search={{ authors: [author.id] }}>
					{author.name}
				</Link>
			</span>
		))}
		{authors.length > 2 && " and others"}
	</span>
);

const DeleteBooksDialogs = () => {
	const dialog = useDeleteBooksDialog();
	return (
		<>
			<AlertDialog
				open={dialog.confirmOpen}
				onOpenChange={(open) => {
					if (!open) dialog.cancel();
				}}
				title={dialog.title}
				textAlign="left"
				description={dialog.copy.description}
				confirmLabel={dialog.copy.confirmLabel}
				destructive
				onConfirm={dialog.confirm}
			/>
			<AlertDialog
				open={dialog.problemOpen}
				onOpenChange={(open) => {
					if (!open) dialog.dismissProblem();
				}}
				title={dialog.problemTitle}
				textAlign="left"
				description={dialog.problemDescription}
				confirmLabel="OK"
				onConfirm={dialog.dismissProblem}
			/>
		</>
	);
};

interface SaveAsShelfSheetProps {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	routeFilters: BookRouteFilters;
}

/** Filter > Save as Shelf… and Library > New Shelf… open this sheet. */
const SaveAsShelfSheet = ({
	query,
	sortOrder,
	hideRead,
	routeFilters,
}: SaveAsShelfSheetProps) => {
	const applyShelf = useLibraryView((s) => s.applyShelf);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	// Library > New Shelf… opens the same sheet from the menu bar.
	const isOpen = useMenuRequests((s) => s.shelfSheetOpen);
	const [name, setName] = useState("");
	const [error, setError] = useState<string | null>(null);

	// The sheet is the page's: leaving the page closes it.
	useEffect(() => () => setShelfSheetOpen(false), []);

	const close = () => {
		setShelfSheetOpen(false);
		setName("");
		setError(null);
	};

	const view = useLibraryView();
	const filterNames = activeFilterNames({
		hideRead,
		readState: view.readState,
		sequence: view.sequence,
		languages: view.languages,
		formats: view.formats,
		tagIds: [],
	});
	const summary = [
		...(hasRouteFilters(routeFilters)
			? ["this view's authors, series, tags and publishers"]
			: []),
		...filterNames,
		query.trim().length > 0 ? `search "${query.trim()}"` : "no search",
		`sorted by ${sortDescription(sortOrder)}`,
	].join(", ");

	const save = async () => {
		const trimmed = name.trim();
		if (trimmed.length === 0) {
			return;
		}

		try {
			const { languages, formats, sequence, readState } =
				useLibraryView.getState();
			const shelf = await createSmartShelf(trimmed, {
				query,
				sortOrder,
				hideRead,
				languages,
				formats,
				sequence,
				readState,
				...routeFiltersToShelf(routeFilters, libraryId),
			});
			applyShelf(shelf);
			close();
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};

	return (
		<>
			<Sheet
				open={isOpen}
				onOpenChange={(open) => {
					if (!open) close();
				}}
				title="Save as shelf"
				width={420}
				onCloseAutoFocus={(event) => {
					// The sheet has no Dialog.Trigger; focus goes back to the books,
					// which the shelf now shows. The find field would open its
					// suggestions over them.
					event.preventDefault();
					document
						.querySelector<HTMLElement>(
							"[data-owns-scroll] [data-collapses-header]",
						)
						?.focus();
				}}
			>
				<div className={styles.shelfForm}>
					<TextInput
						placeholder="Shelf name"
						aria-label="Shelf name"
						autoFocus
						value={name}
						error={error}
						onChange={(event) => {
							setName(event.currentTarget.value);
							setError(null);
						}}
						onKeyDown={(event) => {
							if (event.key === "Enter") {
								void save();
							}
						}}
					/>
					<span className={styles.shelfFormHint}>
						Saves the current filters: {summary}.
					</span>
					<div className={styles.shelfFormActions}>
						<Button variant="default" onClick={close}>
							Cancel
						</Button>
						<Button
							variant="primary"
							onClick={() => void save()}
							disabled={name.trim().length === 0}
						>
							Save
						</Button>
					</div>
				</div>
			</Sheet>
		</>
	);
};

export interface BookViewOptions {
	sortOrder: LibraryBookSortOrderKey;
	searchQuery: string;
}
