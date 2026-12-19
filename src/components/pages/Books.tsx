import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BooksEmptyState } from "@/components/molecules/BooksEmptyState";
import { DeleteShelfDialog } from "@/components/molecules/DeleteShelfDialog";
import { FilterBarActions } from "@/components/molecules/FilterBarActions";
import { MobileUndoBar } from "@/components/molecules/MobileUndoBar";
import { ShelfSheet } from "@/components/molecules/ShelfSheet";
import { SourceChip } from "@/components/molecules/SourceChip";
import { BooksHeader } from "@/components/organisms/BooksHeader";
import { BooksResults } from "@/components/organisms/BooksResults";
import { BulkBar } from "@/components/organisms/BulkBar";
import { BulkEditDialog } from "@/components/organisms/BulkEditDialog";
import { DeleteBooksDialogs } from "@/components/organisms/DeleteBooksDialogs";
import { LibraryContentEdge } from "@/components/organisms/LibraryContentEdge";
import { ContextMenu } from "@/components/ui";
import { commandShortcutHint, shortcutEnvironment } from "@/lib/app-shortcuts";
import { clearSelection, touchSelectsBooks } from "@/lib/book-selection";
import { fixedChipKey } from "@/lib/chip-order";
import {
	ALL_BOOKS_FILTER,
	type BookGridFilter,
	samePlace,
	serializeBookFilter,
	shownBookItems,
	withBaseFilter,
} from "@/lib/book-page-cache";
import {
	booksSeriesOrder,
	booksSortSelection,
	booksViewMenu,
	shelfActionMenu,
} from "@/lib/books-page-menus";
import {
	booksPageFilter,
	manualShelfOf,
	pageLayer,
	pageLayerExcluded,
	pageMembers,
	pageSearchText,
	pageShelfShown,
	pageShown,
	placeOnlyFilter,
	routePlaceKey,
	shelfOnlyFilter,
	withLayerExclusions,
} from "@/lib/books-page-query";
import type { ContextMenuEntry } from "@/lib/context-menu";
import { shelfNameFromChips } from "@/lib/filter-menu";
import { filterScope } from "@/lib/filter-values";
import {
	allHiddenHint,
	HIDDEN_FROM,
	hiddenBy,
	hiddenByFilters,
} from "@/lib/hidden-by-filters";
import { useBookFilters } from "@/lib/hooks/use-book-filters";
import { useBooksBulk } from "@/lib/hooks/use-books-bulk";
import { useBooksShelfChips } from "@/lib/hooks/use-books-shelf-chips";
import { useBooksViewport } from "@/lib/hooks/use-books-viewport";
import { useBookGridInteraction } from "@/lib/hooks/use-book-grid-interaction";
import {
	useBookDetails,
	useBookSelection,
	useBookSelectionSync,
} from "@/lib/hooks/use-book-selection";
import { PHONE_QUERY, useMediaQuery } from "@/lib/hooks/use-breakpoint";
import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { useKeymap } from "@/lib/hooks/use-keymap";
import { useOpenShelf } from "@/lib/hooks/use-open-shelf";
import { useRecentUndo } from "@/lib/hooks/use-recent-undo";
import { useShelfRename } from "@/lib/hooks/use-shelf-actions";
import { useShelfDraft, useShelfSheet } from "@/lib/hooks/use-shelf-draft";
import { useShelfEditMode } from "@/lib/hooks/use-shelf-edit-mode";
import {
	useAddSourceAction,
	useShelfSourceMenu,
	useShelfSourceSession,
} from "@/lib/hooks/use-shelf-sources";
import { useShownEntryKey } from "@/lib/hooks/use-shown-entry-key";
import { useStableValue } from "@/lib/hooks/use-stable-value";
import { keyboardBusyAt, overlayOpen } from "@/lib/keyboard-owner";
import { SCROLL_REGION } from "@/lib/navigation";
import { shelfNavigation } from "@/lib/navigation/shelf-routes";
import { none, some } from "@/lib/option";
import { usePlatform } from "@/lib/platform";
import {
	type SeriesShelf,
	seriesIdLookup,
	seriesShelves,
} from "@/lib/series-shelves";
import { layerActive, layerShown } from "@/lib/shelf-layer";
import { feedRefOfDraft, sourceKey } from "@/lib/shelf-sources";
import {
	type BookRouteFilters,
	hasRouteFilters,
	routePlace,
	sameRoute,
	type ShownView,
} from "@/lib/shelves";
import { macSortMenu, type SeriesOrder } from "@/lib/sort-menu";
import {
	closeBookDetails,
	updateBookSelection,
} from "@/stores/book-selection/store";
import { useBookDrawerWidth } from "@/stores/book-drawer/store";
import { useBookDisplay } from "@/stores/library-view/book-display";
import {
	clearShelfLayer,
	layerFor,
	NO_SHELF_MENU,
	setShelfMenu,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useLibraryView } from "@/stores/library-view/store";
import { useViewTags } from "@/stores/library-view/view-tags";
import {
	useBookCache,
	useLibraryActions,
	useLibraryReady,
	useLibraryTotal,
	useSeriesList,
	useStaleBookSnapshot,
} from "@/stores/library/store";
import { useSources } from "@/stores/sources/store";
import { BooksPageView } from "./BooksPageView";

interface BookSearchOptions {
	/**
	 * The authors, series, tags and publishers the page shows; every one
	 * must match. Its first author, or else its first series, is the place.
	 * On a shelf's page these are its View filters, never its Shelf rules.
	 */
	route: BookRouteFilters;
	/** The shelf whose page this is, when the path names one. */
	shelfId?: string;
}

/**
 * How long the search text must sit still before it becomes a new paged
 * cache key (each distinct key costs backend fetches). The field itself
 * stays instant; only the query is debounced.
 */
const QUERY_DEBOUNCE_MS = 200;

export const Books = ({ route: incomingRoute, shelfId }: BookSearchOptions) => {
	const routeFilters = useStableValue(incomingRoute, sameRoute);
	// The page is about its place; every other value narrows it.
	const place = useMemo(() => routePlace(routeFilters), [routeFilters]);
	const author_id = place?.kind === "author" ? place.id : undefined;
	const series_id = place?.kind === "series" ? place.id : undefined;
	const query = useLibraryView((s) => s.query);
	const sortOrder = useLibraryView((s) => s.sortOrder);
	const hideRead = useLibraryView((s) => s.hideRead);
	const view = useLibraryView((s) => s.view);
	const phone = useMediaQuery(PHONE_QUERY);
	const coarsePointer = useCoarsePointer();
	const touchSelection = phone || coarsePointer;
	const [selectMode, setSelectMode] = useState(false);
	const exitSelectMode = useCallback(() => {
		updateBookSelection(clearSelection);
		setSelectMode(false);
	}, []);
	useEffect(() => {
		if (!touchSelection) setSelectMode(false);
	}, [touchSelection]);
	const listView = view === "list";
	const scrollRegion = listView
		? SCROLL_REGION.libraryList
		: SCROLL_REGION.libraryGrid;
	const setQuery = useLibraryView((s) => s.setQuery);
	const setSortOrder = useLibraryView((s) => s.setSortOrder);
	const setView = useLibraryView((s) => s.setView);
	const languages = useLibraryView((s) => s.languages);
	const formats = useLibraryView((s) => s.formats);
	const sequence = useLibraryView((s) => s.sequence);
	const readState = useLibraryView((s) => s.readState);
	const excludedLanguages = useLibraryView((s) => s.excludedLanguages);
	const excludedFormats = useLibraryView((s) => s.excludedFormats);
	const viewAnyOf = useLibraryView((s) => s.anyOf);
	const emptyFields = useLibraryView((s) => s.emptyFields);
	const excludedEmptyFields = useLibraryView((s) => s.excludedEmptyFields);
	const storedRules = useLibraryView((s) => s.rules);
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
	const openShelf = useOpenShelf();
	const editMode = useShelfEditMode(openShelf);
	useShelfSourceSession(
		openShelf.isSome ? openShelf.value.shelf.id : null,
		editMode.editing,
	);
	const editingDraft = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingDraft
			: null,
	);
	const navigate = useNavigate();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const recentUndo = useRecentUndo(phone, pathname);
	// An author, series, tag or publisher link promises "those books in one
	// click", so a text query from before the click must not keep filtering
	// the results. A shelf's View filters live in its own URL and never clear
	// its saved search.
	// shelfId is in the dependencies: arriving off a shelf clears a stale
	// search once, as the route itself does.
	useEffect(() => {
		if (shelfId !== undefined) return;
		if (hasRouteFilters(routeFilters)) setQuery("");
	}, [routeFilters, shelfId, setQuery]);

	const actions = useLibraryActions();
	const libraryReady = useLibraryReady();
	const cache = useBookCache();
	const lastSnapshot = useStaleBookSnapshot();
	const libraryTotal = useLibraryTotal();
	const libraryId = useLibrarySelection().activeLibrary?.id;
	// A shelf is its rules, plus the books added to it, less those left out.
	// Off a shelf, books dropped on "Book is none of" are left out for now.
	const leftOutBooks = useLibraryView((s) => s.leftOutBooks);
	const setLeftOutBooks = useLibraryView((s) => s.setLeftOutBooks);
	const members = useMemo(
		() =>
			pageMembers(
				openShelf.isSome ? openShelf.value.shelf.filter : null,
				leftOutBooks,
			),
		[openShelf, leftOutBooks],
	);
	const pageLeftOut = !openShelf.isSome && leftOutBooks.length > 0;
	// They belong to the place they were left out of.
	const placeKey = routePlaceKey(place);
	const lastPlaceKey = useRef(placeKey);
	useEffect(() => {
		if (lastPlaceKey.current === placeKey) return;
		lastPlaceKey.current = placeKey;
		setLeftOutBooks([]);
	}, [placeKey, setLeftOutBooks]);
	// On a shelf's own page its rules load from the shelf definition (or the
	// Edit Shelf draft); its View filters come from the URL and session layer.
	const shelfShown = useMemo<ShownView | null>(
		() =>
			pageShelfShown(
				openShelf.isSome ? openShelf.value.shelf.filter : null,
				editingDraft !== null ? editingDraft.shown : null,
			),
		[openShelf, editingDraft],
	);
	const shown = useMemo(
		() =>
			pageShown({
				shelfShown,
				route: routeFilters,
				storedRules,
				view: {
					query,
					sortOrder,
					hideRead,
					languages,
					formats,
					excludedLanguages,
					excludedFormats,
					viewAnyOf,
					emptyFields,
					excludedEmptyFields,
					sequence,
					readState,
				},
			}),
		[
			shelfShown,
			routeFilters,
			storedRules,
			query,
			sortOrder,
			hideRead,
			languages,
			formats,
			excludedLanguages,
			excludedFormats,
			viewAnyOf,
			emptyFields,
			excludedEmptyFields,
			sequence,
			readState,
		],
	);
	// A shelf with no rules of its own is manual: it shows only its
	// hand-added books, starting empty.
	const manualShelf = useMemo(
		() => manualShelfOf(openShelf.isSome, shown, libraryId),
		[openShelf, shown, libraryId],
	);
	// On a shelf out of edit mode, Filter and Find lay filters over it for
	// now; the shelf stays as saved (shelf-layer). Its route filters come
	// from the shelf page's search params.
	const layerShelfId =
		openShelf.isSome && editMode.chrome.layered
			? openShelf.value.shelf.id
			: null;
	const sessionLayer = useShelfSession((s) => layerFor(s, layerShelfId));
	const layer = useMemo(
		() =>
			pageLayer({
				layerShelfId,
				shelfId,
				sessionLayer,
				route: routeFilters,
			}),
		[layerShelfId, shelfId, sessionLayer, routeFilters],
	);
	const layered = layerShelfId !== null && layerActive(layer);
	const layerExcluded = useMemo(
		() => pageLayerExcluded(layerShelfId, layer),
		[layerShelfId, layer],
	);
	// Temporary exclusions narrow the grid like the shelf's own members do.
	const effectiveMembers = useMemo(
		() => withLayerExclusions(members, layerExcluded),
		[members, layerExcluded],
	);
	// Saving the shelf with its layer saves both as one set of rules.
	const effective = useMemo(
		() => (layered ? layerShown(shown, layer) : shown),
		[layered, shown, layer],
	);
	// Leaving the shelf drops its layer: coming back finds it as saved.
	const openShelfId = openShelf.isSome ? openShelf.value.shelf.id : null;
	useEffect(() => {
		const { layerShelfId: laidOver } = useShelfSession.getState();
		if (laidOver !== null && laidOver !== openShelfId) clearShelfLayer();
	}, [openShelfId]);
	const baseQuery = shelfShown !== null ? shown.query : query;
	const debouncedQuery = useDebouncedValue(baseQuery, QUERY_DEBOUNCE_MS);
	const debouncedLayerQuery = useDebouncedValue(
		layered ? layer.query : "",
		QUERY_DEBOUNCE_MS,
	);
	const sourceShelfId = openShelf.isSome ? openShelf.value.shelf.id : null;
	const editingSources = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingSources
			: null,
	);
	const editingSourcesActive = editMode.chrome.members;
	// Sources still saving in the background show as saved.
	const savingSources = useSources((state) =>
		sourceShelfId === null ? undefined : state.savingSources[sourceShelfId],
	);
	const shownSources = editingSourcesActive
		? editingSources
		: (savingSources ?? null);
	const querySourceShelfId =
		editingSourcesActive || savingSources !== undefined ? null : sourceShelfId;
	const draftSourceFeeds = useMemo(
		() => (shownSources !== null ? shownSources.map(feedRefOfDraft) : []),
		[shownSources],
	);
	const fetchingSources = useSources((state) => state.fetching);
	const sourceLoading =
		editingSourcesActive &&
		(editingSources ?? []).some(
			(draft) =>
				fetchingSources[sourceKey(draft.source, draft.feedId)] === true,
		);
	const sourceMenu = useShelfSourceMenu(sourceShelfId, editMode.chrome.members);
	const filter = useMemo<BookGridFilter>(
		() =>
			booksPageFilter({
				shown,
				query: debouncedQuery,
				members: effectiveMembers,
				layered,
				layer,
				layerQuery: debouncedLayerQuery,
				sortOrder,
				bySeries,
				onlyIncluded: manualShelf,
				sourceShelfId: querySourceShelfId,
				draftSourceFeeds,
			}),
		[
			shown,
			debouncedQuery,
			effectiveMembers,
			layered,
			layer,
			debouncedLayerQuery,
			sortOrder,
			bySeries,
			manualShelf,
			querySourceShelfId,
			draftSourceFeeds,
		],
	);
	// On a shelf with filters laid over it, the shelf as it is, books added
	// by hand and all: what the filters hide is measured against it.
	const shelfOnly = useMemo<BookGridFilter | null>(
		() =>
			layered
				? shelfOnlyFilter({
						shown,
						members,
						bySeries,
						onlyIncluded: manualShelf,
						sourceShelfId: querySourceShelfId,
						draftSourceFeeds,
					})
				: null,
		[
			layered,
			shown,
			members,
			bySeries,
			manualShelf,
			querySourceShelfId,
			draftSourceFeeds,
		],
	);
	// The place before any filter or search: its quick language chip, and a
	// series' authors for its trail and byline, hold still while those change.
	const placeOnly = useMemo<BookGridFilter>(
		() => placeOnlyFilter(place),
		[place],
	);
	const baseFilter = shelfOnly ?? (place !== undefined ? placeOnly : null);
	// One BookView request carries the effective filters plus the shelf or
	// place baseline for its sidecars.
	const viewFilter = useMemo<BookGridFilter>(
		() => withBaseFilter(filter, baseFilter),
		[filter, baseFilter],
	);
	// Books from before stand in while new ones load, but only another view
	// of the same place: another place's would land in the wrong layout.
	const staleSnapshot =
		lastSnapshot !== null &&
		samePlace(lastSnapshot.key, serializeBookFilter(viewFilter))
			? lastSnapshot
			: null;

	useEffect(() => {
		if (!libraryReady) return;
		actions.setBookFilter(viewFilter);
	}, [libraryReady, viewFilter, actions]);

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
	const seriesIdOf = useMemo(() => seriesIdLookup(seriesList), [seriesList]);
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
	// snapshot to show), or a draft source feed being fetched. During a
	// search transition we are "searching", not "loading" — the stale grid
	// stays visible.
	const loading =
		!libraryReady ||
		sourceLoading ||
		(!queryResolved && staleSnapshot === null);
	// Dimming hint shown over the stale grid while the new query fetches.
	const isSearching = libraryReady && !queryResolved && staleSnapshot !== null;

	const details = useBookDetails(books);
	const drawerWidth = useBookDrawerWidth((s) => s.width);

	// Coming Back to this entry finds the selection and details as left.
	const entryKey = useShownEntryKey(pathname);
	useBookSelectionSync({
		books,
		resetKey: cache.key,
		viewKey: serializeBookFilter(viewFilter),
		entryKey,
	});
	const { selectedCount, isSelected } = useBookSelection();
	const bulkCount = details.open && selectedCount === 1 ? 0 : selectedCount;
	const selectingBooks = touchSelectsBooks({
		touch: touchSelection,
		selectMode,
		selectedCount,
	});
	// Filled in below, once the shelves are known; read as a menu opens.
	const shelfEntriesRef = useRef<() => ContextMenuEntry[]>(() => []);
	const grid = useBookGridInteraction(
		books,
		useCallback(() => shelfEntriesRef.current(), []),
		selectingBooks,
	);

	const {
		gridContainerRef,
		gridHandleRef,
		gridStartOffset,
		onVisibleRangeChange,
		clearSearchText,
	} = useBooksViewport({
		libraryReady,
		cache,
		filter: viewFilter,
		queryResolved,
		scrollRegion,
		books,
		drawerOpened: details.open,
		openShelf,
		editingShelf: editMode.editing,
		editingDraft,
		layerShelfId,
		sessionLayer,
		setQuery,
	});

	// A genuinely empty library (including first-run with the bundled library)
	// teaches the two ways to populate it; an empty result against a non-empty
	// library is a zero-result filter.
	const emptyLibrary = !loading && (libraryTotal ?? 0) === 0;
	// Only show the zero-result state once the active query has resolved to 0
	// results — never transiently while a new search is still in flight.
	const noMatches =
		!loading && queryResolved && total === 0 && (libraryTotal ?? 0) > 0;
	const showBooks = !emptyLibrary && !noMatches;
	const trimmedQuery = pageSearchText({
		shelfShown,
		layered,
		layerQuery: layer.query,
		baseQuery,
	});

	const seriesOrder: SeriesOrder = booksSeriesOrder(
		series_id,
		author_id,
		bySeries,
	);
	const setPlaceSeriesOrder =
		series_id !== undefined ? setSeriesPageOrder : setAuthorSeriesOrder;
	const onSort = booksSortSelection({
		seriesOrder,
		setPlaceSeriesOrder,
		setSortOrder,
	});
	const display = useBookDisplay();
	const sortMenu = () => [...macSortMenu(sortOrder, seriesOrder, onSort)];
	const viewMenu = (): ContextMenuEntry[] =>
		booksViewMenu({
			phone,
			view,
			onViewChange: setView,
			display,
			onToggleDisplay: display.toggle,
			showSeriesShelves: shelves.isSome,
		});

	// Facets, baseline total and filter fields ride the single keyed BookView.
	const facets = cache.facets;
	const placeFacets =
		place === undefined ? null : (cache.baseFacets ?? cache.facets);
	const placeBaselineTotal =
		place === undefined
			? libraryTotal
			: (cache.baseTotal ??
				cache.baseFacets?.total ??
				cache.facets?.total ??
				null);
	const shelfBaselineTotal = layered
		? (cache.baseTotal ??
			cache.baseFacets?.total ??
			cache.facets?.total ??
			null)
		: null;
	const seriesAuthorFacets =
		series_id === undefined ? [] : (placeFacets?.authors ?? []);
	const soleAuthor =
		seriesAuthorFacets.length === 1 ? seriesAuthorFacets[0] : undefined;
	const setViewTags = useViewTags((s) => s.setTags);
	useEffect(() => {
		setViewTags(facets?.tags ?? []);
	}, [facets, setViewTags]);
	useEffect(() => () => setViewTags([]), [setViewTags]);
	const filterQuery = useMemo(
		() =>
			// While editing a manual shelf, offer values from the whole library
			// so its first rule can be added without adding books first.
			editMode.chrome.members && manualShelf
				? filterScope(ALL_BOOKS_FILTER)
				: filterScope(filter),
		[editMode.chrome.members, manualShelf, filter],
	);
	const viewFields = useMemo(
		() =>
			editMode.chrome.members && manualShelf
				? undefined
				: {
						fields:
							cache.key === serializeBookFilter(viewFilter)
								? cache.filterFields
								: null,
					},
		[
			editMode.chrome.members,
			manualShelf,
			cache.key,
			cache.filterFields,
			viewFilter,
		],
	);
	const filters = useBookFilters({
		route: routeFilters,
		query: filterQuery,
		placeFacets,
		seriesPage: series_id !== undefined,
		layer: layerShelfId === null ? null : { shelfId: layerShelfId, layer },
		viewFields,
	});
	// Clear empties a shelf's View filters and returns to its clean URL;
	// elsewhere it empties the page's filters.
	const clearShelfView = () => {
		clearShelfLayer();
		if (shelfId !== undefined) void navigate(shelfNavigation(shelfId, {}));
	};
	const onClearFilters = () => {
		if (shelfId !== undefined) {
			clearShelfView();
			return;
		}
		filters.clear();
		setLeftOutBooks([]);
	};
	// What filters and find hide from the page: off a shelf, of the place's
	// books; on a shelf with filters laid over it, of the shelf's. A shelf's
	// own rules, in edit mode, hide nothing.
	const hidden = hiddenByFilters({
		shown: queryResolved ? cache.total : null,
		baseline: layered
			? shelfBaselineTotal
			: openShelf.isSome
				? null
				: placeBaselineTotal,
		filtering:
			layered ||
			(!openShelf.isSome &&
				(filters.filtered || pageLeftOut || query.trim() !== "")),
	});
	const hidingBy = hiddenBy({
		searching: query.trim() !== "" || (layered && layer.query.trim() !== ""),
		filtering: layered
			? layerActive({ ...layer, query: "" })
			: filters.filtered || pageLeftOut,
	});
	const clearHiding = () => {
		if (shelfId !== undefined) {
			clearShelfView();
			return;
		}
		filters.clear();
		setLeftOutBooks([]);
		setQuery("");
	};
	// F opens Filter, as / finds, unless typing or a menu is up.
	useKeymap([
		{
			chord: "f",
			when: () => !keyboardBusyAt(document.activeElement) && !overlayOpen(),
			onMatch: () => filters.setMenuOpen(true),
		},
	]);

	const draft = useShelfDraft(
		openShelf,
		shown,
		libraryId,
		editMode.settle,
		layered ? layer : null,
	);
	// Save… saves what shows: on a shelf with a layer, the shelf and the
	// layer combined, as a new shelf.
	const layerName = shelfNameFromChips(filters.chips, layer.query);
	const shelfSheet = useShelfSheet(
		effective,
		libraryId,
		layered && openShelf.isSome
			? `${openShelf.value.shelf.name}${layerName === "" ? "" : ` (${layerName})`}`
			: shelfNameFromChips(filters.chips, baseQuery),
		members,
		editMode.settle,
		layered ? layer : null,
		sourceShelfId,
	);
	const rename = useShelfRename();
	// The Library menu's Update Shelf and Save as New Shelf… follow the page.
	const menuOpen = openShelf.isSome;
	const menuEdited = openShelf.isSome && (draft.canRevert || draft.canFold);
	const menuCanSave =
		filters.filtered || layered || pageLeftOut || baseQuery.trim() !== "";
	useEffect(() => {
		setShelfMenu({
			open: menuOpen,
			edited: menuEdited,
			canSaveAsNew: menuCanSave,
		});
	}, [menuOpen, menuEdited, menuCanSave]);
	useEffect(() => () => setShelfMenu(NO_SHELF_MENU), []);
	const extraChips = useBooksShelfChips({
		openShelf,
		editingMembers: editMode.chrome.members,
		filtered: filters.filtered,
		layerExcluded,
		leftOutBooks,
		effectiveMembers,
		libraryId,
		phone,
	});
	const sourceChips =
		editMode.chrome.members && sourceShelfId !== null && editingSources !== null
			? editingSources.map((draft) => (
					<SourceChip
						key={fixedChipKey(`${draft.source}:${draft.feedId}`)}
						shelfId={sourceShelfId}
						draft={draft}
						phone={phone}
					/>
				))
			: [];
	const allExtraChips = [...sourceChips, ...(extraChips ?? [])];
	const shownExtraChips =
		allExtraChips.length > 0 || extraChips !== null ? allExtraChips : null;
	// Escape leaves edit mode when nothing is left to save, before the grid
	// takes it (it would only empty an empty selection).
	useKeymap(
		[
			{
				chord: "escape",
				when: () =>
					editMode.canLeave &&
					!draft.canRevert &&
					selectedCount === 0 &&
					!keyboardBusyAt(document.activeElement) &&
					!overlayOpen(),
				onMatch: editMode.leave,
			},
		],
		{ capture: true },
	);
	const bulk = useBooksBulk({
		touchSelection,
		exitSelectMode,
		selectedCount,
		openShelf,
		libraryId,
		filter,
	});
	shelfEntriesRef.current = bulk.shelfEntries;
	const env = shortcutEnvironment(usePlatform());
	const updateHint = commandShortcutHint("update-shelf", env);
	const newHint = commandShortcutHint("save-as-new-shelf", env);
	const shelfMenu = (): ContextMenuEntry[] =>
		openShelf.isSome
			? shelfActionMenu({
					shelf: openShelf.value.shelf,
					editing: editMode.editing,
					phone,
					onEdit: editMode.enter,
					onOpenFilters: filters.setMenuOpen,
					onRename: rename.startRename,
					onDuplicate: draft.duplicate,
					onRequestDelete: draft.deletion.requestDelete,
				})
			: [];

	const clearShown =
		(filters.filtered || layered || pageLeftOut) &&
		!editMode.chrome.shelfActions;
	const addShelfFilter = () => {
		if (!editMode.chrome.shelfActions) editMode.enter();
		filters.setMenuOpen(true);
	};
	const addShelfSource = useAddSourceAction({
		enterEditing: () => {
			if (!editMode.chrome.shelfActions) editMode.enter();
		},
		openFilterMenu: () => filters.setMenuOpen(true),
	});
	const emptyManualShelf =
		manualShelf && (!layered || (shelfBaselineTotal ?? 0) === 0);
	const hiddenHint = allHiddenHint(
		hidden,
		layered
			? HIDDEN_FROM.shelf
			: place !== undefined
				? HIDDEN_FROM.place
				: HIDDEN_FROM.library,
		filters.match,
	);
	const barActions = (
		<FilterBarActions
			filtered={filters.filtered || layered || pageLeftOut}
			onShelf={editMode.chrome.shelfActions}
			shelfOpen={openShelf.isSome}
			canRevert={draft.canRevert}
			onRevert={draft.revert}
			saving={draft.saving}
			onUpdate={draft.update}
			onSaveAsNew={draft.saveAsNew}
			onDone={editMode.leave}
			updateShortcut={updateHint.isSome ? updateHint.value : undefined}
			saveAsNewShortcut={newHint.isSome ? newHint.value : undefined}
		/>
	);

	return (
		<BooksPageView
			header={
				<BooksHeader
					quiet={author_id !== undefined}
					soleAuthor={soleAuthor}
					seriesAuthors={seriesAuthorFacets}
					shelf={openShelf.isSome ? openShelf.value.shelf : null}
					shelfMenu={shelfMenu}
					rename={rename}
					filters={filters}
					phone={phone}
					shelfActions={editMode.chrome.shelfActions}
					pageLeftOut={pageLeftOut}
					clearShown={clearShown}
					extraChips={shownExtraChips}
					onClearFilters={onClearFilters}
					onEditRules={editMode.enter}
					sourceMenu={sourceMenu}
					barActions={barActions}
					view={view}
					onViewChange={setView}
					sortOrder={sortOrder}
					seriesOrder={seriesOrder}
					sortMenu={sortMenu}
					viewMenu={viewMenu}
					touchSelection={touchSelection}
					selectingBooks={selectingBooks}
					onExitSelectMode={exitSelectMode}
					onEnterSelectMode={() => setSelectMode(true)}
				/>
			}
			shelfSheet={<ShelfSheet sheet={shelfSheet} />}
			deleteShelfDialog={<DeleteShelfDialog shelfDelete={draft.deletion} />}
			results={
				<BooksResults
					showBooks={showBooks}
					regionRef={gridContainerRef}
					scrollRegion={scrollRegion}
					searching={isSearching}
					grid={grid}
					books={books}
					view={view}
					sortOrder={sortOrder}
					loading={loading}
					resultKey={`${cache.key}:${queryResolved}`}
					gridStartOffset={gridStartOffset}
					onVisibleRangeChange={onVisibleRangeChange}
					handleRef={gridHandleRef}
					isSelected={isSelected}
					shelves={shelves}
					listView={listView}
					authorShelves={authorShelves}
					seriesIdOf={seriesIdOf}
					hidden={hidden}
					hiddenBy={hidingBy}
					onClearHidden={clearHiding}
					bulkCount={bulkCount}
					emptyState={
						<BooksEmptyState
							emptyLibrary={emptyLibrary}
							query={trimmedQuery}
							emptyManualShelf={emptyManualShelf}
							shelfActions={editMode.chrome.shelfActions}
							hiddenHint={hiddenHint}
							onClearSearch={clearSearchText}
							onAddFilter={addShelfFilter}
							sourceAction={addShelfSource}
							onClearFilters={onClearFilters}
						/>
					}
				/>
			}
			contentEdge={
				!showBooks ? <LibraryContentEdge regionRef={gridContainerRef} /> : null
			}
			drawer={{
				book: details.book,
				open: details.open,
				onClose: () => {
					if (phone && !selectMode) updateBookSelection(clearSelection);
					closeBookDetails();
				},
				// Escape deselects: the details show the selection, so they go
				// with it, in one press.
				onEscape: () => {
					updateBookSelection(clearSelection);
					closeBookDetails();
				},
				returnFocusRef: gridContainerRef,
			}}
			contextMenu={
				<ContextMenu
					menu={grid.menu.menu}
					returnFocusRef={gridContainerRef}
					onClose={grid.menu.close}
				/>
			}
			bulkBar={
				<BulkBar
					count={bulkCount}
					items={bulk.bulkBarItems}
					phone={phone}
					onDeselect={exitSelectMode}
					rightInset={details.open && !phone ? drawerWidth : 0}
				/>
			}
			mobileUndoBar={
				recentUndo.visible && bulkCount === 0 ? (
					<MobileUndoBar
						phone={phone}
						rightInset={details.open && !phone ? drawerWidth : 0}
						label={recentUndo.label}
						onUndo={recentUndo.undo}
						onDismiss={recentUndo.dismiss}
					/>
				) : null
			}
			bulkEditDialog={<BulkEditDialog model={bulk.bulkEdit} />}
			deleteBooksDialogs={
				<DeleteBooksDialogs onDeleted={bulk.afterBulkAction} />
			}
		/>
	);
};
