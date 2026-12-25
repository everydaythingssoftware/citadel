import { create } from "zustand";

import type {
	AuthorUpdate,
	BookCustomValue,
	BookListField,
	BookUpdate,
	CoverThumbnail,
	CustomColumnDef,
	CustomValueDto,
	DeleteBooksOutcome,
	FilterPath,
	FilterValuePage,
	LibraryAuthor,
	LibraryBook,
	LibraryBookFacets,
	LibraryBookQuery,
	BookViewQuery,
	BookViewResponse,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
	NewAuthor,
} from "@/bindings";
import {
	ALL_BOOKS_FILTER,
	advanceSnapshot,
	applyBookPage,
	BOOK_PAGE_SIZE,
	bookViewPageIncludes,
	bookViewRequestKey,
	type BookGridFilter,
	type BookSnapshot,
	type FetchedBookPage,
	cacheForKey,
	compareBySeriesIndex,
	fetchedWhole,
	emptyBookCache,
	invalidateBookCache,
	type PagedBookCache,
	pagesCoveringRange,
	pagesToFetch,
	serializeBookFilter,
	toBookQuery,
	toBookViewQuery,
} from "@/lib/book-page-cache";
import {
	createBookPageScheduler,
	isAbortError,
	splitViewportPages,
} from "@/lib/book-page-scheduler";
import { sortAuthors } from "@/lib/domain/author";
import type { Library, Options } from "@/lib/services/library";
import { libraryCatalog } from "@/lib/services/library-catalog";
import { clearUndoHistory } from "@/stores/undo/store";

/** An update that changes only whether the book is finished. */
const readStatusUpdate = (isRead: boolean): BookUpdate => ({
	author_id_list: null,
	tag_list: null,
	title: null,
	timestamp: null,
	publication_date: null,
	is_read: isRead,
	description: null,
	series: null,
	series_index: null,
	language_list: null,
});

export enum LibraryState {
	uninitialized = "uninitialized",
	initializing = "initializing",
	ready = "ready",
	error = "error",
}

interface LibraryActions {
	// Core actions
	loadAuthors: () => Promise<void>;
	loadSeries: () => Promise<void>;
	/** Loads tags with book counts. Lazy: only the Tags page needs them. */
	loadTags: () => Promise<void>;
	/** Loads publishers with book counts. Lazy: only the Publishers page needs them. */
	loadPublishers: () => Promise<void>;
	/**
	 * How many books each filter would leave, for a filter combination:
	 * each dimension counted as if its own filter were off.
	 */
	queryBookFacets: (filter: BookGridFilter) => Promise<LibraryBookFacets>;
	/**
	 * One field's values among the books `query` matches, for the Filter
	 * menu: found by `search`, up to `limit`.
	 */
	listFilterValues: (
		query: LibraryBookQuery,
		field: BookListField,
		search: string | null,
		limit: number,
		at?: FilterPath | null,
	) => Promise<FilterValuePage>;
	/** The value fields with values among the books `query` matches. */
	listFilterFields: (query: LibraryBookQuery) => Promise<BookListField[]>;
	initialize: (connection: string | Options) => Promise<void>;
	reset: () => void;

	// Paged book grid
	/**
	 * Points the paged cache at a new filter combination. A changed key swaps
	 * in an empty cache (next generation); pages are then fetched on demand
	 * by `ensureBookRange`.
	 */
	setBookFilter: (filter: BookGridFilter) => void;
	/**
	 * Fetches whichever pages covering the inclusive item-index range
	 * [start, end] are missing from the current cache. Overlapping calls
	 * de-dupe in flight; results only land while their cache key and
	 * generation are still current.
	 */
	ensureBookRange: (start: number, end: number) => Promise<void>;
	/**
	 * Schedules page fetches for the grid's current visible item range
	 * [start, end] plus ±1 prefetch padding. Fast scrollbar jumps settle
	 * briefly before hitting the network, visible pages load before padding,
	 * concurrency is capped, and superseded HTTP fetches are aborted.
	 */
	setVisibleBookRange: (start: number, end: number) => void;
	/**
	 * After a mutation: drops all cached pages (visible ones refetch lazily),
	 * marks the full list stale, and refreshes the series list and the
	 * unfiltered library total.
	 */
	invalidateBooks: () => void;

	// Library management
	listCustomColumns: () => Promise<CustomColumnDef[]>;
	getCustomValuesForBook: (bookId: string) => Promise<BookCustomValue[]>;
	setCustomValue: (
		bookId: string,
		columnId: number,
		value: CustomValueDto | null,
	) => Promise<void>;
	addBookGenres: (bookId: string, genres: string[]) => Promise<void>;
	setBookCoverFromMetadata: (bookId: string, coverId: string) => Promise<void>;
	setBookCoverFromFile: (bookId: string, image: Blob) => Promise<void>;

	// Book and author mutations. Each one clears the undo history (it can't
	// be undone), except marking books finished, whose caller registers its
	// own undo entry.
	updateBook: (bookId: string, updates: BookUpdate) => Promise<void>;
	/** Marks books finished or not, refreshing the grid once. */
	setBooksRead: (bookIds: readonly string[], isRead: boolean) => Promise<void>;
	/**
	 * Updates many books one after another, refreshing the grid once at the
	 * end, even after a failure part way. Can't be undone.
	 */
	updateBooks: (
		updates: readonly { id: string; update: BookUpdate }[],
	) => Promise<void>;
	updateAuthor: (authorId: string, updates: AuthorUpdate) => Promise<void>;
	/** Resolves with the authors as created, IDs included. */
	createAuthors: (newAuthors: NewAuthor[]) => Promise<LibraryAuthor[]>;
	deleteAuthor: (authorId: string) => Promise<void>;
	/** Deletes books and moves their folders to the trash; see the service. */
	deleteBooks: (bookIds: LibraryBook["id"][]) => Promise<DeleteBooksOutcome>;
	deleteBookIdentifier: (bookId: string, identifierId: number) => Promise<void>;
	upsertBookIdentifier: (
		bookId: string,
		identifierId: number | null,
		label: string,
		value: string,
	) => Promise<void>;
}

interface LibraryStoreState {
	// Library instance
	library: Library | null;
	libraryState: LibraryState;
	libraryError: Error | null;
	/**
	 * Path of the library the current visible generation belongs to — set
	 * atomically at the flip, never during a shadow load. The UI derives
	 * "which library am I looking at" from this instead of the settings
	 * store's instantly-updated activeLibraryId.
	 */
	confirmedLibraryPath: string | null;

	// Paged book grid state
	bookFilter: BookGridFilter;
	bookCache: PagedBookCache;
	bookPagesError: string | null;
	/**
	 * Last successfully resolved query snapshot. Kept across key changes so the
	 * grid can show stale results while the new query is in flight (stale-while-
	 * revalidate), avoiding a blank flash on every debounced keystroke.
	 */
	staleBookSnapshot: BookSnapshot | null;
	/**
	 * Grid-sized cover thumbnails by book id, requested in the background as
	 * each page of books lands. The grid renders these instead of decoding
	 * full-resolution covers.
	 */
	coverThumbs: ReadonlyMap<LibraryBook["id"], CoverThumbnail>;
	/** Unfiltered library size (for "N of M books"); null until known. */
	libraryTotal: number | null;
	/**
	 * True once the open-time thumbnail seed (the cheap index read) has landed
	 * for the current library. The first-run flow's "Preparing covers" stage
	 * holds until this flips; background thumbnail generation continues after.
	 */
	coversSeeded: boolean;

	// Authors state
	authors: LibraryAuthor[];
	authorsLoading: boolean;
	authorsError: string | null;

	// Series state
	series: LibrarySeries[];
	seriesLoading: boolean;
	seriesError: string | null;

	// Tag and publisher lists with book counts. `null` until first loaded;
	// loaded on demand by their pages rather than at library open.
	tags: LibraryTag[] | null;
	tagsLoading: boolean;
	publishers: LibraryPublisher[] | null;
	publishersLoading: boolean;

	// Stable actions object containing ALL actions
	actions: LibraryActions;
}

const initialState = {
	library: null,
	libraryState: LibraryState.uninitialized,
	libraryError: null,
	confirmedLibraryPath: null,
	bookFilter: ALL_BOOKS_FILTER,
	bookCache: emptyBookCache(serializeBookFilter(ALL_BOOKS_FILTER), 0),
	bookPagesError: null,
	staleBookSnapshot: null as BookSnapshot | null,
	coverThumbs: new Map<LibraryBook["id"], CoverThumbnail>(),
	libraryTotal: null,
	coversSeeded: false,
	authors: [],
	authorsLoading: false,
	authorsError: null,
	series: [],
	seriesLoading: false,
	seriesError: null,
	tags: null as LibraryTag[] | null,
	tagsLoading: false,
	publishers: null as LibraryPublisher[] | null,
	publishersLoading: false,
};

const localLibraryFromPath = (path: string): Options => ({
	libraryPath: path,
	libraryType: "calibre",
	connectionType: "local",
});

const isCursorMismatch = (error: unknown): boolean =>
	error instanceof Error && /cursor/i.test(error.message);

// In-flight de-dupe (module scope: promises are not store state).
const inFlightBookPages = new Map<string, Promise<FetchedBookPage | null>>();
// Book ids whose thumbnails have been requested (in flight or landed), so a
// page refetch doesn't re-ask. Cleared on invalidation: re-asking is cheap
// (the backend cache answers by cover mtime) and picks up replaced covers.
const requestedThumbIds = new Set<string>();

// Shadow-switch machinery (module scope: non-reactive coordination).
//
// A switch loads the target library into a SHADOW generation while the old
// content stays rendered: `LibraryCatalog.open` + authors/series/total + first page
// all resolve into locals, and only a fully-loaded shadow commits (the
// flip). `pendingSwitch` identifies the one shadow allowed to flip; every
// other async commit site checks `canCommitActive` (or, for the lists,
// `trackListRequest`), so results fetched for a superseded library (or
// during a pending shadow, when the backend global may already point at the
// target) can never land in visible state.
let shadowTokenCounter = 0;
let pendingSwitch: { token: number; path: string } | null = null;
// A cancelled or failed switch re-opens the confirmed library, but the
// backend global keeps pointing elsewhere until that open resolves. The
// restore token holds the same guard as a pending shadow for that window,
// so no read or mutation reaches the wrong library in between.
let pendingRestore: number | null = null;
// The backend holds ONE global library; `LibraryCatalog.open` swaps it. Opens are
// serialized so a cancel's restore cannot race a superseded shadow's open
// (last call in the chain always wins the global, in call order).
let backendOpenChain: Promise<unknown> = Promise.resolve();

// The newest request for each list; an older one's answer never lands.
const newestListRequest = { authors: 0, series: 0, tags: 0, publishers: 0 };

const SWITCH_IN_PROGRESS_ERROR = "A library switch is in progress";

/** The backend global may not match the visible library: a shadow switch is
 * loading, or a cancelled/failed switch is still restoring. */
const isBackendDiverted = (): boolean =>
	pendingSwitch !== null || pendingRestore !== null;

const openBackend = (options: Options): Promise<Library> => {
	const open = backendOpenChain.then(() => libraryCatalog.open(options));
	backendOpenChain = open.catch(() => undefined);
	return open;
};

interface Settled<T> {
	value: T | null;
	error: string | null;
}

/** Resolves a shadow-load fact without failing the whole load: value +
 * error message, mirroring how `loadAuthors`/`loadSeries` isolate failures. */
const settleWithMessage = async <T>(
	promise: Promise<T>,
	fallback: string,
): Promise<Settled<T>> => {
	try {
		return { value: await promise, error: null };
	} catch (error) {
		return {
			value: null,
			error: error instanceof Error ? error.message : fallback,
		};
	}
};

export const useLibraryStore = create<LibraryStoreState>((set, get) => {
	/** Run a complete operation against one confirmed library; reject stale completions. */
	const withActiveLibrary = async <T>(
		operation: (library: Library, assertCurrent: () => void) => Promise<T>,
		invalidate: boolean | ((result: T) => boolean) = false,
	): Promise<T> => {
		if (isBackendDiverted()) throw new Error(SWITCH_IN_PROGRESS_ERROR);
		const library = get().library;
		const token = shadowTokenCounter;
		if (!library) throw new Error("Library not initialized");
		const assertCurrent = () => {
			if (
				isBackendDiverted() ||
				get().library !== library ||
				token !== shadowTokenCounter
			) {
				throw new Error("Library changed while the operation was in progress");
			}
		};
		const result = await operation(library, assertCurrent);
		assertCurrent();
		if (typeof invalidate === "function" ? invalidate(result) : invalidate)
			get().actions.invalidateBooks();
		return result;
	};

	/** A change to the library that Undo can't take back. */
	const writeLibrary = <T>(
		operation: (library: Library, assertCurrent: () => void) => Promise<T>,
		invalidate: boolean | ((result: T) => boolean) = true,
	): Promise<T> =>
		withActiveLibrary(operation, invalidate).finally(clearUndoHistory);

	const canCommitActive = (generation: number): boolean =>
		!isBackendDiverted() && generation === get().bookCache.generation;

	/**
	 * Starts tracking a list request. The returned check says whether its
	 * answer may land: not after a newer request for the list, a switch (even
	 * a cancelled one) or a reset. A dropped answer leaves the loading flag
	 * alone, because whatever replaced the request sets or clears it.
	 */
	const trackListRequest = (
		list: keyof typeof newestListRequest,
	): (() => boolean) => {
		const { library } = get();
		const shadowToken = shadowTokenCounter;
		const request = ++newestListRequest[list];
		return () =>
			request === newestListRequest[list] &&
			shadowToken === shadowTokenCounter &&
			get().library === library;
	};

	/** Starts the list loads again whose answers a switch has dropped. */
	const resumeListLoads = (): void => {
		const {
			actions,
			authorsLoading,
			seriesLoading,
			tagsLoading,
			publishersLoading,
		} = get();
		if (authorsLoading) void actions.loadAuthors();
		if (seriesLoading) void actions.loadSeries();
		if (tagsLoading) void actions.loadTags();
		if (publishersLoading) void actions.loadPublishers();
	};

	/**
	 * Re-points the backend global at the confirmed library after a cancelled
	 * or failed switch, holding the diverted guard until the open resolves.
	 * Fetches were refused (and in-flight answers discarded) meanwhile, so a
	 * successful restore bumps the generation — loaded pages stay, and the
	 * grid refetches only the ones it's missing — and resumes the list loads.
	 */
	const restoreBackend = (libraryPath: string): void => {
		const token = ++shadowTokenCounter;
		pendingRestore = token;
		openBackend(localLibraryFromPath(libraryPath)).then(
			() => {
				if (pendingRestore !== token) return;
				pendingRestore = null;
				if (pendingSwitch !== null) return;
				set((state) => ({
					bookCache: {
						...state.bookCache,
						generation: state.bookCache.generation + 1,
					},
				}));
				resumeListLoads();
			},
			(error: unknown) => {
				if (pendingRestore !== token) return;
				pendingRestore = null;
				console.error("Failed to restore the active library backend:", error);
				if (pendingSwitch !== null) return;
				set(({ tags, publishers }) => ({
					libraryError:
						error instanceof Error ? error : new Error(String(error)),
					authorsLoading: false,
					seriesLoading: false,
					// Empty lists (not null) so no page loads them: the backend may
					// still have the other library open.
					tags: tags ?? [],
					tagsLoading: false,
					publishers: publishers ?? [],
					publishersLoading: false,
				}));
			},
		);
	};

	const thumbUnchanged = (
		prev: CoverThumbnail | undefined,
		next: CoverThumbnail,
	): boolean =>
		prev !== undefined &&
		prev.url === next.url &&
		prev.width === next.width &&
		prev.height === next.height &&
		prev.cover_colors?.thumbhash === next.cover_colors?.thumbhash &&
		Boolean(prev.cover_colors?.palette) === Boolean(next.cover_colors?.palette);

	const mergeCoverThumbs = (
		thumbs: CoverThumbnail[],
		generation: number,
	): void => {
		if (thumbs.length === 0) return;
		if (!canCommitActive(generation)) return;
		set((state) => {
			let changed = false;
			for (const thumb of thumbs) {
				if (!thumbUnchanged(state.coverThumbs.get(thumb.book_id), thumb)) {
					changed = true;
					break;
				}
			}
			if (!changed) return state;
			const next = new Map(state.coverThumbs);
			for (const thumb of thumbs) next.set(thumb.book_id, thumb);
			return { coverThumbs: next };
		});
	};

	/**
	 * Fire-and-forget thumbnail fetch for freshly landed page items. Failures
	 * un-mark the ids so a later page fetch retries; the grid just keeps its
	 * fallback rendering in the meantime. Skipped entirely while a shadow
	 * switch is pending: the requests would race the backend swap.
	 */
	const ensureCoverThumbs = (books: LibraryBook[]): void => {
		if (isBackendDiverted()) return;
		const { library } = get();
		if (!library) return;
		const generation = get().bookCache.generation;
		const wanted = books
			.filter(
				(book) => book.cover_image !== null && !requestedThumbIds.has(book.id),
			)
			.map((book) => book.id);
		if (wanted.length === 0) return;
		for (const id of wanted) requestedThumbIds.add(id);

		void library
			.ensureCoverThumbnails(wanted)
			.then((thumbs) => mergeCoverThumbs(thumbs, generation))
			.catch((error: unknown) => {
				for (const id of wanted) requestedThumbIds.delete(id);
				console.error("Failed to load cover thumbnails:", error);
			});
	};

	/**
	 * Background warm pass, run once per library open after the initial index
	 * seed: generates thumbnails for any books not yet in the cache.
	 */
	const warmCoverThumbs = async (): Promise<void> => {
		const { library } = get();
		const generation = get().bookCache.generation;
		if (!library) return;
		try {
			mergeCoverThumbs(await library.warmCoverThumbnails(), generation);
		} catch (error) {
			console.error("Failed to warm cover thumbnails:", error);
		}
	};

	/**
	 * Reads one page of a view. It isn't applied here: the pages a range
	 * asked for land together (`ensureBookRange`), so a new view never shows
	 * with some of its visible books still missing. A viewport fetch carries
	 * a signal, and an aborted one reads as nothing.
	 */
	const fetchBookPage = (
		library: Library,
		filter: BookGridFilter,
		key: string,
		generation: number,
		pageIndex: number,
		signal?: AbortSignal,
	): Promise<FetchedBookPage | null> => {
		const cache = get().bookCache;
		const prevCursor =
			pageIndex > 0 && cache.key === key && cache.generation === generation
				? (cache.nextCursors.get(pageIndex - 1) ?? null)
				: null;
		const include = pageIndex === 0 ? bookViewPageIncludes(filter) : [];
		const request = toBookViewQuery(filter, pageIndex, {
			cursor: prevCursor,
			include,
		});
		const flightKey = `${generation}:${bookViewRequestKey(request)}`;
		const existing = inFlightBookPages.get(flightKey);
		if (existing) return existing;

		const read = (body: BookViewQuery): Promise<BookViewResponse> =>
			library.queryBookView(body, signal ? { signal } : undefined);

		const flight = (async (): Promise<FetchedBookPage | null> => {
			try {
				let response: BookViewResponse;
				try {
					response = await read(request);
				} catch (error) {
					if (
						prevCursor === null ||
						signal?.aborted ||
						!isCursorMismatch(error)
					)
						throw error;
					// A stale cursor falls back cleanly to the offset page.
					response = await read(
						toBookViewQuery(filter, pageIndex, { include }),
					);
				}
				if (
					signal?.aborted ||
					!canCommitActive(generation) ||
					get().bookCache.key !== key
				)
					return null;
				// A series reads in series order unless sorted otherwise; the
				// backend only sorts by title/author, so the (single,
				// unbounded) series page is sorted by series_index here.
				const items =
					filter.seriesIds.length > 0 && filter.bySeries !== false
						? [...response.items].sort(compareBySeriesIndex)
						: response.items;
				return {
					key,
					generation,
					pageIndex,
					items,
					total: response.total,
					nextCursor: response.next_cursor ?? null,
					...(pageIndex === 0
						? {
								facets: response.facets ?? null,
								baseFacets: response.base_facets ?? null,
								baseTotal: response.base_total ?? null,
								filterFields: response.filter_fields ?? null,
							}
						: {}),
				};
			} catch (error) {
				if (
					signal?.aborted ||
					isAbortError(error) ||
					!canCommitActive(generation) ||
					get().bookCache.key !== key
				) {
					return null;
				}
				set({
					bookPagesError:
						error instanceof Error ? error.message : "Failed to load books",
				});
				return null;
			} finally {
				inFlightBookPages.delete(flightKey);
			}
		})();
		inFlightBookPages.set(flightKey, flight);
		return flight;
	};

	/**
	 * Applies the pages a range read, all in one step. Viewport fetches ask
	 * for thumbnails only while their page is still in view.
	 */
	const applyBookPages = (
		pages: readonly (FetchedBookPage | null)[],
		options?: { gateThumbsByViewport?: boolean },
	) => {
		const fetched = pages.filter(
			(page): page is FetchedBookPage => page !== null,
		);
		if (fetched.length === 0) return;
		set((state) => {
			const nextCache = fetched.reduce(applyBookPage, state.bookCache);
			return {
				bookCache: nextCache,
				staleBookSnapshot: advanceSnapshot(nextCache, state.staleBookSnapshot),
				bookPagesError: null,
			};
		});
		for (const page of fetched) {
			if (
				!options?.gateThumbsByViewport ||
				viewportScheduler.isRelevant(
					`${page.generation}:${page.key}`,
					page.pageIndex,
				)
			) {
				ensureCoverThumbs(page.items);
			}
		}
	};

	const viewportScheduler = createBookPageScheduler({
		isPageLoaded: (contextKey, pageIndex) => {
			const { bookCache } = get();
			if (`${bookCache.generation}:${bookCache.key}` !== contextKey) {
				return true;
			}
			return bookCache.pages.has(pageIndex) && !bookCache.stale.has(pageIndex);
		},
		fetchPage: async (contextKey, pageIndex, signal) => {
			if (isBackendDiverted()) return false;
			const { library, bookFilter, bookCache } = get();
			if (!library) return false;
			if (`${bookCache.generation}:${bookCache.key}` !== contextKey) {
				return false;
			}
			const page = await fetchBookPage(
				library,
				bookFilter,
				bookCache.key,
				bookCache.generation,
				pageIndex,
				signal,
			);
			applyBookPages([page], { gateThumbsByViewport: true });
			return page !== null;
		},
	});

	const refreshLibraryTotal = async (): Promise<void> => {
		const { library } = get();
		if (!library) return;
		const generation = get().bookCache.generation;
		try {
			// limit 0: count-only query (items stay empty, total ignores paging).
			const page = await library.queryBooks({
				...toBookQuery(ALL_BOOKS_FILTER, 0),
				limit: 0,
			});
			if (!canCommitActive(generation)) return;
			set({ libraryTotal: page.total });
		} catch (error) {
			console.error("Failed to load library total:", error);
		}
	};

	return {
		...initialState,

		// Stable actions object - ALL actions go here, created once and never change
		actions: {
			loadAuthors: async () => {
				const { library } = get();
				if (!library) return;
				if (isBackendDiverted()) return;
				const isCurrent = trackListRequest("authors");

				set({ authorsLoading: true, authorsError: null });
				try {
					const authors = await library.listAuthors();
					if (!isCurrent()) return;
					set({ authors: authors.sort(sortAuthors), authorsLoading: false });
				} catch (error) {
					if (!isCurrent()) return;
					set({
						authorsError:
							error instanceof Error ? error.message : "Failed to load authors",
						authorsLoading: false,
					});
				}
			},

			loadSeries: async () => {
				const { library } = get();
				if (!library) return;
				if (isBackendDiverted()) return;
				const isCurrent = trackListRequest("series");

				set({ seriesLoading: true, seriesError: null });
				try {
					const series = await library.listSeries();
					if (!isCurrent()) return;
					set({ series, seriesLoading: false });
				} catch (error) {
					if (!isCurrent()) return;
					set({
						seriesError:
							error instanceof Error ? error.message : "Failed to load series",
						seriesLoading: false,
					});
				}
			},

			loadTags: async () => {
				const { library } = get();
				if (!library) return;
				if (isBackendDiverted()) return;
				const isCurrent = trackListRequest("tags");

				set({ tagsLoading: true });
				try {
					const tags = await library.listTags();
					if (!isCurrent()) return;
					set({ tags, tagsLoading: false });
				} catch (error) {
					console.error("Failed to load tags", error);
					if (!isCurrent()) return;
					// An empty list (not null) so the page does not retry in a loop.
					set({ tags: [], tagsLoading: false });
				}
			},

			queryBookFacets: (filter) =>
				withActiveLibrary((library) =>
					library.queryBookFacets(toBookQuery(filter, 0)),
				),

			listFilterValues: (query, field, search, limit, at) =>
				withActiveLibrary((library) =>
					library.listFilterValues(query, field, search, limit, at ?? null),
				),

			listFilterFields: (query) =>
				withActiveLibrary((library) => library.listFilterFields(query)),

			loadPublishers: async () => {
				const { library } = get();
				if (!library) return;
				if (isBackendDiverted()) return;
				const isCurrent = trackListRequest("publishers");

				set({ publishersLoading: true });
				try {
					const publishers = await library.listPublishers();
					if (!isCurrent()) return;
					set({ publishers, publishersLoading: false });
				} catch (error) {
					console.error("Failed to load publishers", error);
					if (!isCurrent()) return;
					// An empty list (not null) so the page does not retry in a loop.
					set({ publishers: [], publishersLoading: false });
				}
			},

			setBookFilter: (filter: BookGridFilter) => {
				const key = serializeBookFilter(filter);
				const prev = get().bookCache;
				const cache = cacheForKey(prev, key);
				if (cache !== prev) viewportScheduler.cancelAll();
				set({ bookFilter: filter, bookCache: cache });
			},

			setVisibleBookRange: (start: number, end: number) => {
				if (isBackendDiverted()) return;
				const { library, bookFilter, bookCache } = get();
				if (!library) return;
				if (bookCache.key !== serializeBookFilter(bookFilter)) return;

				const { visible, padding } =
					fetchedWhole(bookFilter) || bookCache.total === 0
						? { visible: [0], padding: [] }
						: splitViewportPages(start, end, BOOK_PAGE_SIZE, bookCache.total);

				for (const pageIndex of visible) {
					if (bookCache.stale.has(pageIndex)) continue;
					const cachedItems = bookCache.pages.get(pageIndex);
					if (cachedItems) ensureCoverThumbs(cachedItems);
				}

				const contextKey = `${bookCache.generation}:${bookCache.key}`;
				viewportScheduler.setViewport(contextKey, visible, padding);
			},

			ensureBookRange: async (start: number, end: number) => {
				// No new fetches for the outgoing generation while a shadow
				// switch is loading: the backend global may already point at
				// the target library, and the old content is about to be
				// replaced wholesale.
				if (isBackendDiverted()) return;
				const { library, bookFilter, bookCache } = get();
				if (!library) return;
				// Only serve the current key; a filter change mid-scroll means
				// the caller's range belongs to a retired cache.
				if (bookCache.key !== serializeBookFilter(bookFilter)) return;

				// A series is fetched whole as page 0 (see toBookQuery). A view
				// that resolved to no books still wants page 0: once a book is
				// added it is stale, and nothing else would fetch it again.
				const wantedPages =
					fetchedWhole(bookFilter) || bookCache.total === 0
						? [0]
						: pagesCoveringRange(start, end, BOOK_PAGE_SIZE, bookCache.total);
				const missing = pagesToFetch(bookCache, wantedPages);
				if (missing.length === 0) return;

				applyBookPages(
					await Promise.all(
						missing.map((pageIndex) =>
							fetchBookPage(
								library,
								bookFilter,
								bookCache.key,
								bookCache.generation,
								pageIndex,
							),
						),
					),
				);
			},

			invalidateBooks: () => {
				viewportScheduler.cancelAll();
				// Re-request thumbnails as pages refetch: unchanged covers answer
				// from the backend's mtime-keyed cache, replaced covers regenerate.
				// Existing map entries stay so covers don't flash placeholders.
				requestedThumbIds.clear();
				set((state) => ({
					bookCache: invalidateBookCache(state.bookCache),
				}));
				// Mutations can rename/create series, change the library size,
				// and change per-author book counts (which ride on the authors
				// payload); refresh all three in the background.
				void get().actions.loadSeries();
				void get().actions.loadAuthors();
				// Tag and publisher lists are lazy; refresh only once asked for.
				const { tags, tagsLoading, publishers, publishersLoading } = get();
				if (tags !== null || tagsLoading) void get().actions.loadTags();
				if (publishers !== null || publishersLoading)
					void get().actions.loadPublishers();
				void refreshLibraryTotal();
				// Refresh page 0's sidecars even when scrolled past it.
				void get().actions.ensureBookRange(0, 0);
				// No full re-sweep here: visible pages refetch lazily and the
				// prefetch padding covers normal scrolling. The open-time sweep
				// guarantee degrades only for a scrollbar yank in the seconds
				// right after an edit — not worth ~total/100 queries per
				// mutation.
			},

			initialize: async (connection: string | Options) => {
				const options =
					typeof connection === "string"
						? localLibraryFromPath(connection)
						: connection;
				const libraryPath =
					options.connectionType === "local"
						? options.libraryPath
						: options.url;
				const startState = get();
				const confirmedPath = startState.confirmedLibraryPath;
				const switchingFromReady =
					startState.libraryState === LibraryState.ready &&
					confirmedPath !== null;

				// Switching back to the confirmed library (rapid A→B→A) is a
				// cancel: drop the pending shadow — its loads resolve into the
				// void — and re-point the backend global at the confirmed
				// library, which a superseded shadow's open may have moved.
				if (switchingFromReady && libraryPath === confirmedPath) {
					if (pendingSwitch === null) return;
					pendingSwitch = null;
					restoreBackend(libraryPath);
					return;
				}

				// A shadow load for this exact path is already in flight (the
				// initializer effect can re-fire with an unchanged path): let
				// it finish rather than racing a duplicate.
				if (pendingSwitch?.path === libraryPath) return;

				// On a switch the old content stays fully rendered through the
				// whole load — no teardown, `libraryState` stays `ready`. Only
				// the boot path (no confirmed library yet) clears state up
				// front, exactly as initialize always did.
				requestedThumbIds.clear();
				if (!switchingFromReady) {
					set((state) => ({
						libraryState: LibraryState.initializing,
						libraryError: null,
						bookCache: emptyBookCache(
							state.bookCache.key,
							state.bookCache.generation + 1,
						),
						staleBookSnapshot: null,
						coverThumbs: new Map<LibraryBook["id"], CoverThumbnail>(),
						libraryTotal: null,
						coversSeeded: false,
					}));
				}

				const shadowToken = ++shadowTokenCounter;
				pendingSwitch = { token: shadowToken, path: libraryPath };

				const filterAtStart = get().bookFilter;
				const keyAtStart = serializeBookFilter(filterAtStart);

				try {
					const library = await openBackend(options);
					if (pendingSwitch?.token !== shadowToken) return;
					// Boot path mirrors the old flow: the client handle lands
					// before the metadata does (the first-run flow observes
					// CONNECTED at this point). On a switch the handle only
					// becomes visible at the flip.
					if (!switchingFromReady) set({ library });

					// Shadow facts load in parallel; each failure is isolated
					// exactly as loadAuthors/loadSeries/refreshLibraryTotal do
					// today — only an open failure fails the whole initialize.
					// Seeding the cached thumbnail index here means frame 1 of
					// the grid already has every known ThumbHash and sizeHint.
					const isAllBooksStart =
						keyAtStart === serializeBookFilter(ALL_BOOKS_FILTER);
					const [authors, series, totalCount, firstPage, seededThumbs] =
						await Promise.all([
							settleWithMessage(
								library.listAuthors(),
								"Failed to load authors",
							),
							settleWithMessage(library.listSeries(), "Failed to load series"),
							isAllBooksStart
								? Promise.resolve({ value: null, error: null })
								: settleWithMessage(
										library.queryBooks({
											...toBookQuery(ALL_BOOKS_FILTER, 0),
											limit: 0,
										}),
										"Failed to load library total",
									),
							settleWithMessage(
								library.queryBookView(
									toBookViewQuery(filterAtStart, 0, {
										include: bookViewPageIncludes(filterAtStart),
									}),
								),
								"Failed to load books",
							),
							settleWithMessage(
								library.listCoverThumbnails(),
								"Failed to seed cover thumbnails",
							),
						]);
					if (pendingSwitch?.token !== shadowToken) return;

					// FLIP — one zustand set(): a single React commit that swaps
					// the active generation, its data, and the confirmed library
					// together. No blank frame between the old and new library.
					// Scroll-adjacent view state (bookFilter key, library-view
					// store) is intentionally untouched, matching the old
					// initialize.
					const shadowPages = new Map<number, LibraryBook[]>();
					const shadowNextCursors = new Map<number, string | null>();
					if (firstPage.value !== null) {
						const items =
							filterAtStart.seriesIds.length > 0
								? [...firstPage.value.items].sort(compareBySeriesIndex)
								: firstPage.value.items;
						shadowPages.set(0, items);
						shadowNextCursors.set(0, firstPage.value.next_cursor ?? null);
					}
					const shadowCache: PagedBookCache = {
						key: keyAtStart,
						generation: get().bookCache.generation + 1,
						total: firstPage.value?.total ?? null,
						pages: shadowPages,
						stale: new Set(),
						facets: firstPage.value?.facets ?? null,
						baseFacets: firstPage.value?.base_facets ?? null,
						baseTotal: firstPage.value?.base_total ?? null,
						filterFields: firstPage.value?.filter_fields ?? null,
						nextCursors: shadowNextCursors,
					};
					const cache = cacheForKey(shadowCache, get().bookCache.key);
					const seededCoverThumbs = new Map<
						LibraryBook["id"],
						CoverThumbnail
					>();
					for (const thumb of seededThumbs.value ?? []) {
						seededCoverThumbs.set(thumb.book_id, thumb);
						// Already-described thumbnails need no ensure POST when
						// page 0 (or a later page) tries to fetch their covers.
						requestedThumbIds.add(thumb.book_id);
					}
					set({
						library,
						libraryState: LibraryState.ready,
						libraryError: null,
						confirmedLibraryPath: libraryPath,
						bookCache: cache,
						staleBookSnapshot: advanceSnapshot(cache, null),
						coverThumbs: seededCoverThumbs,
						libraryTotal: isAllBooksStart
							? (firstPage.value?.total ?? null)
							: (totalCount.value?.total ?? null),
						coversSeeded: true,
						authors: authors.value ? authors.value.sort(sortAuthors) : [],
						authorsLoading: false,
						authorsError: authors.error,
						series: series.value ?? [],
						seriesLoading: false,
						seriesError: series.error,
						// Lazy lists belong to the old library; their pages reload.
						tags: null,
						tagsLoading: false,
						publishers: null,
						publishersLoading: false,
						bookPagesError: firstPage.error,
					});
					pendingSwitch = null;
					ensureCoverThumbs(cache.pages.get(0) ?? []);

					// GC the old generation: in-flight page fetches stamped with
					// a superseded generation can never land, so drop their
					// de-dupe entries and cancel any viewport fetches.
					viewportScheduler.cancelAll();
					for (const flightKey of inFlightBookPages.keys()) {
						if (!flightKey.startsWith(`${cache.generation}:`)) {
							inFlightBookPages.delete(flightKey);
						}
					}

					// Background warm (as before): thumbnails for any scroll
					// offset; book pages load lazily via ensureBookRange.
					void warmCoverThumbs();
				} catch (error) {
					if (pendingSwitch?.token !== shadowToken) return;
					pendingSwitch = null;
					console.error("Failed to initialize library:", error);
					const normalizedError =
						error instanceof Error ? error : new Error(String(error));
					if (!switchingFromReady) {
						set({
							libraryState: LibraryState.error,
							libraryError: normalizedError,
						});
						return;
					}
					// A failed switch keeps the old content on screen (no
					// teardown, state stays ready); the shell surfaces the toast.
					// Always restore: `init_client` swaps the backend global
					// before granting the asset scope, so even a rejected open
					// can leave the backend pointing at the target.
					restoreBackend(confirmedPath);
					set({ libraryError: normalizedError });
				}
			},

			reset: () => {
				viewportScheduler.cancelAll();
				pendingSwitch = null;
				pendingRestore = null;
				requestedThumbIds.clear();
				set((state) => ({
					...initialState,
					// Keep the generation monotonic so fetches started before the
					// reset cannot land in the fresh cache.
					bookCache: emptyBookCache(
						initialState.bookCache.key,
						state.bookCache.generation + 1,
					),
					actions: state.actions,
				}));
			},

			listCustomColumns: () =>
				withActiveLibrary((library) => library.listCustomColumns()),
			getCustomValuesForBook: (id) =>
				withActiveLibrary((library) => library.getCustomValuesForBook(id)),
			setCustomValue: (id, columnId, value) =>
				writeLibrary(
					(library) => library.setCustomValue(id, columnId, value),
					true,
				),
			addBookGenres: (id, genres) =>
				writeLibrary((library) => library.addBookGenres(id, genres), true),
			setBookCoverFromMetadata: (id, coverId) =>
				writeLibrary(
					(library) => library.setBookCoverFromMetadata(id, coverId),
					true,
				),
			setBookCoverFromFile: (id, image) =>
				writeLibrary(
					(library) => library.setBookCoverFromFile(id, image),
					true,
				),

			updateBook: (id, updates) =>
				writeLibrary((library) => library.updateBook(id, updates)),

			setBooksRead: (ids, isRead) =>
				withActiveLibrary(async (library, assertCurrent) => {
					try {
						for (const id of ids) {
							await library.updateBook(id, readStatusUpdate(isRead));
							assertCurrent();
						}
					} finally {
						if (ids.length > 0) get().actions.invalidateBooks();
					}
				}),

			updateBooks: (updates) =>
				writeLibrary(async (library, assertCurrent) => {
					try {
						for (const { id, update } of updates) {
							await library.updateBook(id, update);
							assertCurrent();
						}
					} finally {
						if (updates.length > 0) get().actions.invalidateBooks();
					}
				}, false),

			updateAuthor: (id, updates) =>
				writeLibrary(async (library, assertCurrent) => {
					await library.updateAuthor(id, updates);
					assertCurrent();
					await get().actions.loadAuthors();
				}, true),

			createAuthors: (authors) =>
				writeLibrary(async (library, assertCurrent) => {
					const created = await library.createAuthors(authors);
					assertCurrent();
					await get().actions.loadAuthors();
					return created;
				}, false),

			deleteAuthor: (id) =>
				writeLibrary(async (library, assertCurrent) => {
					await library.deleteAuthor(id);
					assertCurrent();
					await get().actions.loadAuthors();
				}, false),

			deleteBooks: (bookIds) =>
				writeLibrary(async (library, assertCurrent) => {
					const outcome = await library.deleteBooks(bookIds);
					assertCurrent();
					set((state) => {
						const coverThumbs = new Map(state.coverThumbs);
						for (const id of bookIds) coverThumbs.delete(id);
						return { coverThumbs };
					});
					return outcome;
				}, true),

			deleteBookIdentifier: (id, identifierId) =>
				writeLibrary(
					(library) => library.deleteBookIdentifier(id, identifierId),
					true,
				),

			upsertBookIdentifier: (id, identifierId, label, value) =>
				writeLibrary(
					(library) =>
						library.upsertBookIdentifier(id, identifierId, label, value),
					true,
				),
		},
	};
});

// Selectors for library state
export const useLibraryState = () =>
	useLibraryStore((state) => state.libraryState);
export const useLibraryReady = () =>
	useLibraryStore((state) => state.libraryState === LibraryState.ready);
export const useConfirmedLibraryPath = () =>
	useLibraryStore((state) => state.confirmedLibraryPath);
export const useLibraryInitializing = () =>
	useLibraryStore((state) => state.libraryState === LibraryState.initializing);
export const useLibraryError = () =>
	useLibraryStore((state) => state.libraryError);

// Selectors for the paged book grid
export const useBookCache = () => useLibraryStore((state) => state.bookCache);
export const useBookPagesError = () =>
	useLibraryStore((state) => state.bookPagesError);
export const useStaleBookSnapshot = () =>
	useLibraryStore((state) => state.staleBookSnapshot);
export const useCoverThumb = (bookId: LibraryBook["id"]) =>
	useLibraryStore((state) => state.coverThumbs.get(bookId));
export const useCoverThumbsMap = () =>
	useLibraryStore((state) => state.coverThumbs);
export const useLibraryTotal = () =>
	useLibraryStore((state) => state.libraryTotal);

// Selectors for authors
export const useAuthors = () => useLibraryStore((state) => state.authors);
export const useAuthorsLoading = () =>
	useLibraryStore((state) => state.authorsLoading);
export const useAuthorsError = () =>
	useLibraryStore((state) => state.authorsError);

// Selectors for series
export const useSeriesList = () => useLibraryStore((state) => state.series);
/** Each series list's ids by name, built once per list for every row that asks. */
const seriesIdsByName = new WeakMap<LibrarySeries[], Map<string, number>>();
const seriesIdIndex = (series: LibrarySeries[]) => {
	let index = seriesIdsByName.get(series);
	if (!index) {
		index = new Map(series.map(({ name, id }) => [name, id]));
		seriesIdsByName.set(series, index);
	}
	return index;
};
/** Books carry only their series' name; filtering by series needs its id. */
export const useSeriesId = (name: string | null) =>
	useLibraryStore((state) =>
		name === null ? undefined : seriesIdIndex(state.series).get(name),
	);
export const useSeriesLoading = () =>
	useLibraryStore((state) => state.seriesLoading);

// Selectors for tags and publishers (lazy; `null` until first loaded)
export const useTags = () => useLibraryStore((state) => state.tags);
export const useTagsLoading = () =>
	useLibraryStore((state) => state.tagsLoading);
export const usePublishers = () => useLibraryStore((state) => state.publishers);
export const usePublishersLoading = () =>
	useLibraryStore((state) => state.publishersLoading);

// Selector for stable actions object
export const useLibraryActions = () =>
	useLibraryStore((state) => state.actions);

// Another library (a switch, a forget, a reset) makes the undo history
// meaningless: its entries name books of the library that was open.
useLibraryStore.subscribe((state, previous) => {
	if (state.library !== previous.library) clearUndoHistory();
});
