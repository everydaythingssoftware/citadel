import clsx from "clsx";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { GridViewGlyph, ListViewGlyph } from "@/components/icons/ViewGlyphs";
import {
	AlertDialog,
	Button,
	Checkbox,
	ContextMenu,
	SearchField,
	SegmentedControl,
	type SegmentedControlItem,
	Select,
} from "@/components/ui";
import { bookCountStatus } from "@/lib/book-count";
import {
	type BookPageEmpty,
	type BookPageSearch,
	bookPageEmpty,
	bookPageEmptyCopy,
	hasSubjectIds,
	type Place,
	placePathname,
	type UnavailablePage,
} from "@/lib/book-page";
import {
	type BookGridFilter,
	serializeBookFilter,
	shownBookItems,
} from "@/lib/book-page-cache";
import { useBookGridInteraction } from "@/lib/hooks/use-book-grid-interaction";
import { type BookPageModel, useBookPage } from "@/lib/hooks/use-book-page";
import {
	useBookDetails,
	useBookSelection,
	useBookSelectionSync,
} from "@/lib/hooks/use-book-selection";
import { useDeleteBooksDialog } from "@/lib/hooks/use-delete-books-dialog";
import { useEntryScroll } from "@/lib/hooks/use-entry-scroll";
import { useLibraryKeymap } from "@/lib/hooks/use-library-keymap";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import { useSectionLink } from "@/lib/hooks/use-list-return";
import { useNewShelfSheet } from "@/lib/hooks/use-shelf-actions";
import { useShownEntryKey } from "@/lib/hooks/use-shown-entry-key";
import { useUnavailableBookPage } from "@/lib/hooks/use-unavailable-book-page";
import { SCROLL_REGION, scrollRegionAttributes } from "@/lib/navigation";
import { closeBookDetails } from "@/stores/book-selection/store";
import {
	useBookCache,
	useLibraryActions,
	useLibraryReady,
	useLibraryTotal,
	useStaleBookSnapshot,
} from "@/stores/library/store";
import {
	LibraryBookSortOrder,
	type LibraryBookSortOrderKey,
	type LibraryBookView,
	useLibraryView,
} from "@/stores/library-view/store";
import { useMenuRequests } from "@/stores/menu-requests/store";
import { BookGrid, type BookGridHandle } from "../molecules/BookGrid";
import { BookPageHeading } from "../molecules/BookPageHeading";
import { EmptyLibrary, EmptyState } from "../molecules/EmptyState";
import { ShelfChangesMenu } from "../molecules/ShelfChangesMenu";
import { BookDetailsDrawer } from "../organisms/BookDrawer";
import { BookShelfControls } from "../organisms/BookShelfControls";
import styles from "./Books.module.css";

const SORT_LABELS: Record<LibraryBookSortOrderKey, string> = {
	nameAz: "Name (A–Z)",
	nameZa: "Name (Z–A)",
	authorAz: "Author (A–Z)",
	authorZa: "Author (Z–A)",
	addedNewest: "Recently added",
	addedOldest: "Oldest added",
};

const VIEW_OPTIONS: readonly SegmentedControlItem<LibraryBookView>[] = [
	{
		value: "grid",
		label: <GridViewGlyph />,
		"aria-label": "Grid view",
	},
	{
		value: "list",
		label: <ListViewGlyph />,
		"aria-label": "List view",
	},
];

interface BooksProps {
	/** What the page is about: All Books, a subject or a shelf. */
	place: Place;
	/** The page's search params: what the viewer added to it. */
	search: BookPageSearch;
}

/**
 * A book page: All Books, one author's, series', tag's or publisher's
 * books, or a shelf's. The same grid on each; the place decides the
 * heading and what is built in. There is one instance for the whole app
 * (BookPageHost): another page is a change of props — its own field text,
 * books, scroll and selection — not a new grid.
 */
export const Books = ({ place, search }: BooksProps) => {
	const page = useBookPage(place, search);
	// The subject isn't in the library, or the shelf isn't available here.
	if (place.kind !== "allBooks" && page.title.kind === "missing")
		return <UnavailableBooks what={place.kind} />;
	return <BooksView page={page} />;
};

/** What a new shelf would save, in words, for the sheet that names it. */
const shelfSummary = ({ view }: BookPageModel): string => {
	const text = view.query.trim();
	return [
		...(hasSubjectIds(view) ? ["this page’s filters"] : []),
		text.length > 0 ? `search “${text}”` : "no search",
		`sorted by ${SORT_LABELS[view.sortOrder]}`,
		view.hideRead ? "hiding read books" : "showing read books",
	].join(", ");
};

const BooksView = ({ page }: { page: BookPageModel }) => {
	const { place, view: filters } = page;
	const view = useLibraryView((s) => s.view);
	const listView = view === "list";
	const scrollRegion = listView
		? SCROLL_REGION.libraryList
		: SCROLL_REGION.libraryGrid;
	const setView = useLibraryView((s) => s.setView);

	const actions = useLibraryActions();
	const libraryReady = useLibraryReady();
	const cache = useBookCache();
	const staleSnapshot = useStaleBookSnapshot();
	const libraryTotal = useLibraryTotal();

	// The text is the URL's, which typing reaches after a pause: each
	// distinct filter is a cache key and costs backend fetches.
	const filter = useMemo<BookGridFilter>(
		() => ({
			text: filters.query,
			authorIds: filters.authorIds,
			seriesIds: filters.seriesIds,
			tagIds: filters.tagIds,
			publisherIds: filters.publisherIds,
			hideRead: filters.hideRead,
			sortOrder: filters.sortOrder,
		}),
		[filters],
	);
	// The page being shown, as distinct from another page whose filters
	// happen to name the same view.
	const placeKey = placePathname(place);

	// The grid's last reported viewport; pages covering it (plus ±1 padding)
	// are scheduled whenever the cache key or generation moves (filter change,
	// mutation). A filter change resets to the top, so don't ask the new query
	// for the old scroll offset before the grid resets scrollTop.
	const lastRangeRef = useRef({ start: 0, end: 0 });
	const lastCacheKeyRef = useRef(cache.key);
	// A new page fetches from its top; a page coming back has its kept pages
	// already, and the grid reports its restored range once it paints.
	// biome-ignore lint/correctness/useExhaustiveDependencies: placeKey is the trigger — another page's last visible range must not fetch for this one.
	useLayoutEffect(() => {
		lastRangeRef.current = { start: 0, end: 0 };
	}, [placeKey]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: cache.key/cache.generation are triggers — a new filter or an invalidation must refetch the pages behind the current viewport.
	useEffect(() => {
		if (!libraryReady) return;
		if (lastCacheKeyRef.current !== cache.key) {
			lastCacheKeyRef.current = cache.key;
			lastRangeRef.current = { start: 0, end: 0 };
		}
		const { start, end } = lastRangeRef.current;
		actions.setVisibleBookRange(start, end);
	}, [libraryReady, cache.key, cache.generation, actions]);

	const onVisibleRangeChange = useCallback(
		(start: number, end: number) => {
			lastRangeRef.current = { start, end };
			actions.setVisibleBookRange(start, end);
		},
		[actions],
	);

	// Stale-while-revalidate: while the new query's first page is in flight
	// (cache.total === null), show the previous snapshot so the grid never
	// blanks. Once the new query resolves, live cache takes over.
	//
	// The snapshot is the last view resolved, which on a new page is the
	// page that was left: showing it while this one loads would put another
	// page's books under this page's name or scroll, so it is kept for the
	// filter changes of a page already showing its own books.
	const queryResolved = cache.total !== null;
	const gridReady = queryResolved && cache.key === serializeBookFilter(filter);
	const [showsOwnBooks, setShowsOwnBooks] = useState(gridReady);
	useEffect(() => {
		if (gridReady) setShowsOwnBooks(true);
	}, [gridReady]);
	// Arriving at another page is not a filter change on this one: the stale
	// snapshot would put the page left behind's books under this page's
	// heading and scroll. Only this place's own changes may reuse it.
	const [shownPlaceKey, setShownPlaceKey] = useState(placeKey);
	if (shownPlaceKey !== placeKey) {
		setShownPlaceKey(placeKey);
		setShowsOwnBooks(false);
	}
	const snapshot = showsOwnBooks ? staleSnapshot : null;
	const books = useMemo(
		() => shownBookItems(cache, snapshot),
		[cache, snapshot],
	);
	const total = queryResolved ? cache.total : (staleSnapshot?.total ?? 0);

	// True loading = no resolved data at all (fresh library open, no stale
	// snapshot to show). During a search transition we are "searching", not
	// "loading" — the stale grid stays visible.
	const loading = !libraryReady || (!queryResolved && snapshot === null);
	// Dimming hint shown over the stale grid while the new query fetches.
	const isSearching = libraryReady && !queryResolved && snapshot !== null;

	const details = useBookDetails(books);

	// Coming Back to this entry finds the selection and details as left.
	const entryKey = useShownEntryKey(placePathname(place));
	useBookSelectionSync({
		books,
		resetKey: cache.key,
		viewKey: serializeBookFilter(filter),
		placeKey,
		entryKey,
	});
	const { selectedCount, isSelected } = useBookSelection();
	const grid = useBookGridInteraction(books);
	// The list above the name, and the way back to it as it was left.
	const section = useSectionLink(place);

	const searchInputRef = useRef<HTMLInputElement>(null);
	const gridContainerRef = useRef<HTMLDivElement>(null);
	// Filled in by the virtualized BookGrid; lets keyboard selection scroll
	// rows into view even when their cards are not mounted.
	const gridHandleRef = useRef<BookGridHandle | null>(null);
	// Back returns the grid to where it was left; a new search, filter or
	// sort starts at the top. Generation bumps from same-key invalidations
	// (a mutation) share the key, so they keep the scroll.
	const { startOffset: gridStartOffset, restore: gridRestore } = useEntryScroll(
		{
			region: scrollRegion,
			elementRef: gridContainerRef,
			viewKey: cache.key,
			placeKey,
			viewReady: gridReady,
			content: books,
		},
	);

	// Point the store at this page's cache before paint, so a page visited
	// before paints its own books in its arriving frame, and a new page
	// paints loading rather than the page it was left from. This runs after
	// the entry-scroll effects above, whose arrival it depends on.
	useLayoutEffect(() => {
		if (!libraryReady) return;
		actions.setBookFilter(filter);
	}, [libraryReady, filter, actions]);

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
		onClearSearch: page.clearText,
	});

	const shelfSheet = useNewShelfSheet(page.filterToSave);
	const shelfMenuRef = useRef<HTMLButtonElement>(null);

	// A genuinely empty library (including first-run with the bundled library)
	// teaches the two ways to populate it; an empty result against a non-empty
	// library is a zero-result filter.
	const emptyLibrary = !loading && (libraryTotal ?? 0) === 0;
	// Only show the zero-result state once the active query has resolved to 0
	// results — never transiently while a new search is still in flight.
	const noMatches =
		!loading && queryResolved && total === 0 && (libraryTotal ?? 0) > 0;
	const showBooks = !emptyLibrary && !noMatches;
	const regionProps = {
		ref: gridContainerRef,
		...scrollRegionAttributes(scrollRegion),
		className: clsx(
			styles.gridArea,
			"ctd-scroller",
			isSearching && styles.gridAreaSearching,
		),
	};

	// Built-in filters are fixed; the ones the viewer added can be removed.
	const searchTokens = page.tokens.map((token) => ({
		id: token.key,
		label: token.label,
		title: token.title,
		...(token.removable && { onRemove: () => page.removeCustom(token) }),
	}));

	return (
		<div className={styles.page} data-owns-scroll>
			{page.title.kind !== "none" && (
				<BookPageHeading
					name={page.title.kind === "named" ? page.title.name : null}
					section={section.section}
					onSectionClick={section.onClick}
					mark={
						page.shelfChanges.isSome ? (
							<ShelfChangesMenu
								ref={shelfMenuRef}
								// The menu leaves with the changes, so the keyboard goes
								// on to the books.
								update={() => {
									page.shelfChanges.value?.update();
									gridContainerRef.current?.focus();
								}}
								revert={() => {
									page.shelfChanges.value?.revert();
									gridContainerRef.current?.focus();
								}}
								saveAsNew={shelfSheet.show}
							/>
						) : undefined
					}
				/>
			)}
			{/*
			 * Finder-style scope bar above the grid's scroll region. It is a
			 * size container: the sidebar and window both change the panel's
			 * width, so its controls reflow on the bar's own width.
			 */}
			<div className={styles.scopeBar}>
				<div
					className={clsx(
						styles.scopeControls,
						searchTokens.length > 1 && styles.scopeControlsRoomy,
					)}
				>
					<span
						className={clsx(
							styles.searchWrap,
							searchTokens.length > 1 && styles.searchWrapRoomy,
						)}
					>
						<SearchField
							ref={searchInputRef}
							placeholder={searchTokens.length > 0 ? undefined : "Search"}
							aria-label="Search book titles and authors"
							value={page.text}
							onChange={(event) => page.setText(event.currentTarget.value)}
							className={styles.searchInput}
							tokens={searchTokens.length > 0 ? searchTokens : undefined}
						/>
					</span>
					<SegmentedControl
						aria-label="Library view"
						items={VIEW_OPTIONS}
						value={view}
						onChange={setView}
						selectOnFocus
						className={styles.viewControl}
					/>
					<Select
						width={150}
						className={styles.sortControl}
						aria-label="Sort order"
						options={(
							Object.keys(LibraryBookSortOrder) as LibraryBookSortOrderKey[]
						).map((key) => ({
							value: key,
							label: SORT_LABELS[key],
						}))}
						value={filters.sortOrder}
						onChange={(value) =>
							page.setSortOrder(value as LibraryBookSortOrderKey)
						}
						// A series shows in series order, whatever the sort.
						disabled={filters.seriesIds.length > 0}
					/>
					<span className={styles.unreadToggle}>
						<Checkbox
							label="Unread only"
							checked={filters.hideRead}
							onCheckedChange={page.setHideRead}
						/>
					</span>
					<BookShelfControls
						onShelf={page.onShelf}
						sheet={shelfSheet}
						summary={shelfSummary(page)}
						returnFocusRef={shelfMenuRef}
					/>
				</div>
			</div>
			{showBooks ? (
				// The scroll region is the listbox VoiceOver reads, in both views: it
				// keeps focus while arrows move the cursor (aria-activedescendant),
				// since the virtualized books come and go. Its keys live in
				// use-library-keymap.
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
					<BookGrid
						view={view}
						showAddedDate={
							filters.sortOrder === "addedNewest" ||
							filters.sortOrder === "addedOldest"
						}
						menuBookId={grid.menuBookId}
						cursor={grid.cursor}
						bookList={books}
						loading={loading}
						bookActions={grid.bookActions}
						isSelected={isSelected}
						scrollElementRef={gridContainerRef}
						initialScrollOffset={gridReady ? gridStartOffset : undefined}
						restoreOffset={gridRestore?.offset}
						restoreToken={gridRestore?.token}
						resultKey={`${cache.key}:${queryResolved}`}
						handleRef={gridHandleRef}
						onVisibleRangeChange={onVisibleRangeChange}
					/>
				</div>
			) : (
				<div {...regionProps} tabIndex={-1}>
					{emptyLibrary ? <EmptyLibrary /> : <NoBooks page={page} />}
				</div>
			)}
			<div className={styles.footer}>
				<span className={styles.footerText} aria-live="polite">
					{bookCountStatus({
						loading,
						total,
						libraryTotal,
						selectedCount,
					})}
				</span>
			</div>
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

/** What the button of an empty page undoes: the first thing in the way. */
const emptyPageAction = (
	page: BookPageModel,
	empty: BookPageEmpty,
): (() => void) => {
	switch (empty.kind) {
		case "search":
			return page.clearText;
		case "customFilters":
			return page.clearCustom;
		case "unreadOnly":
			return () => page.setHideRead(false);
		case "place":
			return () => {};
	}
};

/** A page of a library with books that shows none, and the way to more. */
const NoBooks = ({ page }: { page: BookPageModel }) => {
	const empty = bookPageEmpty(page.view);
	const copy = bookPageEmptyCopy(page.place, empty);
	return (
		<EmptyState
			art={empty.kind === "search" ? "search" : "shelf"}
			title={copy.title}
			description={copy.description.isSome ? copy.description.value : undefined}
		>
			{copy.action.isSome ? (
				<Button variant="default" onClick={emptyPageAction(page, empty)}>
					{copy.action.value}
				</Button>
			) : undefined}
		</EmptyState>
	);
};

/**
 * In place of a book page that can't show: an unknown author, series, tag
 * or publisher, or a shelf that is gone or belongs to another library.
 */
export const UnavailableBooks = ({ what }: { what: UnavailablePage }) => {
	const { copy, leave } = useUnavailableBookPage(what);
	return (
		<div className={styles.page}>
			<EmptyState title={copy.title} description={copy.description}>
				<Button variant="default" onClick={leave}>
					{copy.action}
				</Button>
			</EmptyState>
		</div>
	);
};

/** "Delete 2 books?" and, when files stayed behind, what to do about them. */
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
