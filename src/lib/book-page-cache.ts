/**
 * Pure logic for the library's paged book cache (stores/library/store.ts).
 *
 * The cover grid no longer holds every book in memory: it keeps one cache
 * entry per filter combination (the serialized cache key) holding the total
 * match count plus a sparse map of fetched pages. Everything here is plain
 * data-in/data-out so it can be unit-tested without Tauri.
 */

import type {
	BookListField,
	BookSequence,
	BookSortOrder,
	BookViewInclude,
	BookViewQuery,
	LibraryBook,
	LibraryBookFacets,
	LibraryBookFilter,
	LibraryBookQuery,
	ReadState,
	SourceFeedRef,
} from "@/bindings";
import {
	canonicalExpression,
	type FilterExpression,
	toRules,
} from "@/lib/filter-expression";
import type {
	LibraryBookSortOrderKey,
	ShelfListField,
} from "@/lib/platform/settings/types";

/**
 * Books fetched per page. 150 covers is 15–37 virtualized shelf rows
 * (4–10 columns per row), so an initial desktop viewport (with overscan)
 * stays inside page 0, while one page of fully hydrated books stays a
 * small IPC payload.
 */
export const BOOK_PAGE_SIZE = 150;

/** The grid's filter state; one cache key per distinct combination. */
export interface BookGridFilter {
	/** Raw search text (debounced upstream); trimmed for the query/key. */
	text: string;
	/** Each list keeps the books that have every one of its values. */
	authorIds: string[];
	seriesIds: number[];
	tagIds: number[];
	publisherIds: number[];
	hideRead: boolean;
	/** Calibre language codes, e.g. `fra`. */
	languages?: string[];
	/** File formats, e.g. `EPUB`. */
	formats?: string[];
	/** Each excluded list keeps the books that have none of its values. */
	excludedAuthorIds?: string[];
	excludedSeriesIds?: number[];
	excludedTagIds?: number[];
	excludedPublisherIds?: number[];
	excludedLanguages?: string[];
	excludedFormats?: string[];
	/** The lists whose values combine by any rather than all. */
	matchAny?: ShelfListField[];
	/** Lists where having no value counts as one more value ("is None"). */
	emptyFields?: ShelfListField[];
	/** Lists where a book must have some value ("is not None"). */
	excludedEmptyFields?: ShelfListField[];
	/** A non-flat expression (top-level any or a group), when there is one. */
	rules?: FilterExpression | null;
	sequence?: BookSequence | null;
	readState?: ReadState | null;
	sortOrder: LibraryBookSortOrderKey;
	/** An author's books shelved by series: fetched whole, like a series. */
	bySeries?: boolean;
	/** Books matched whatever the rest says, unless excluded: a shelf's own. */
	includeBookIds?: string[];
	/** Books never matched: those left out of a shelf. */
	excludeBookIds?: string[];
	/** Only the included books (none when empty), still narrowed: a manual shelf. */
	onlyIncluded?: boolean;
	/** A shelf whose linked source matches join its books (ADR 0024 step 4). */
	sourceShelfId?: string | null;
	/** Draft source feeds in Edit Shelf whose matches preview in the grid. */
	draftSourceFeeds?: SourceFeedRef[];
	/**
	 * Filters laid over the rest, which narrow what it keeps, books added
	 * by hand included: a shelf's temporary filters and find text. Only
	 * its filters are read: not its sort, its book lists or its own narrow.
	 */
	narrow?: BookGridFilter | null;
	/** Baseline shelf or place for BookView sidecars (base_total, base_facets). */
	baseFilter?: BookGridFilter | null;
}

export const ALL_BOOKS_FILTER: BookGridFilter = {
	text: "",
	authorIds: [],
	seriesIds: [],
	tagIds: [],
	publisherIds: [],
	hideRead: false,
	languages: [],
	formats: [],
	sequence: null,
	readState: null,
	sortOrder: "authorAz",
};

const SORT_ORDER_TO_BACKEND: Record<LibraryBookSortOrderKey, BookSortOrder> = {
	nameAz: "TitleAsc",
	nameZa: "TitleDesc",
	authorAz: "AuthorAsc",
	authorZa: "AuthorDesc",
	addedNewest: "AddedDesc",
	addedOldest: "AddedAsc",
};

const normalizedText = (filter: BookGridFilter): string | null => {
	const trimmed = filter.text.trim();
	return trimmed.length > 0 ? trimmed : null;
};

/**
 * Cache key for a filter combination. Sorting is part of the key: a page
 * fetched under one sort order holds different indices under another.
 */
const sorted = <TValue extends string | number>(
	values: readonly TValue[] | undefined,
): TValue[] =>
	[...(values ?? [])].sort((a, b) => String(a).localeCompare(String(b)));

/** The author or series the filter's page is about, as `samePlace` reads. */
const filterPlace = (filter: BookGridFilter): string | null => {
	const [author] = filter.authorIds;
	if (author !== undefined) return `author:${author}`;
	const [series] = filter.seriesIds;
	return series === undefined ? null : `series:${series}`;
};

export const serializeBookFilter = (filter: BookGridFilter): string =>
	JSON.stringify([
		normalizedText(filter),
		filterPlace(filter),
		[
			sorted(filter.authorIds),
			sorted(filter.seriesIds),
			sorted(filter.tagIds),
			sorted(filter.publisherIds),
		],
		filter.hideRead,
		filter.sortOrder,
		sorted(filter.languages),
		sorted(filter.formats),
		filter.sequence ?? null,
		filter.readState ?? null,
		filter.bySeries === true,
		// Only what narrows further, so views from before keep their keys.
		...(hasExclusionsOrAny(filter)
			? [
					[
						sorted(filter.excludedAuthorIds),
						sorted(filter.excludedSeriesIds),
						sorted(filter.excludedTagIds),
						sorted(filter.excludedPublisherIds),
						sorted(filter.excludedLanguages),
						sorted(filter.excludedFormats),
					],
					sorted(filter.matchAny),
				]
			: []),
		...(hasNoneFields(filter)
			? [
					{
						empty: sorted(filter.emptyFields),
						notEmpty: sorted(filter.excludedEmptyFields),
					},
				]
			: []),
		...(hasBookIds(filter)
			? [
					{
						include: sorted(filter.includeBookIds),
						exclude: sorted(filter.excludeBookIds),
					},
				]
			: []),
		...(hasRules(filter)
			? [canonicalExpression(filter.rules as FilterExpression)]
			: []),
		...(filter.narrow === undefined || filter.narrow === null
			? []
			: [{ narrow: serializeBookFilter({ ...filter.narrow, narrow: null }) }]),
		...(filter.onlyIncluded === true ? [true] : []),
		...(filter.sourceShelfId ? [{ sourceShelfId: filter.sourceShelfId }] : []),
		...((filter.draftSourceFeeds?.length ?? 0) > 0
			? [
					{
						draftSourceFeeds: [...(filter.draftSourceFeeds ?? [])]
							.map((feed) => `${feed.source}\u0000${feed.feedId}`)
							.sort(),
					},
				]
			: []),
		...(filter.baseFilter === undefined || filter.baseFilter === null
			? []
			: [
					{
						base: serializeBookFilter({
							...filter.baseFilter,
							baseFilter: null,
						}),
					},
				]),
	]);

const hasBookIds = (filter: BookGridFilter): boolean =>
	(filter.includeBookIds?.length ?? 0) > 0 ||
	(filter.excludeBookIds?.length ?? 0) > 0;

const hasRules = (filter: BookGridFilter): boolean =>
	filter.rules !== undefined && filter.rules !== null;

const hasNoneFields = (filter: BookGridFilter): boolean =>
	(filter.emptyFields?.length ?? 0) > 0 ||
	(filter.excludedEmptyFields?.length ?? 0) > 0;

const hasExclusionsOrAny = (filter: BookGridFilter): boolean =>
	[
		filter.excludedAuthorIds,
		filter.excludedSeriesIds,
		filter.excludedTagIds,
		filter.excludedPublisherIds,
		filter.excludedLanguages,
		filter.excludedFormats,
		filter.matchAny,
	].some((list) => (list?.length ?? 0) > 0);

const LIST_FIELD_TO_BACKEND: Record<ShelfListField, BookListField> = {
	authors: "Authors",
	series: "Series",
	tags: "Tags",
	publishers: "Publishers",
	languages: "Languages",
	formats: "Formats",
};

/**
 * The backend query for one page of a filter.
 *
 * Series filters are special-cased to a single unbounded page: books in a
 * series read in series order, but the backend only sorts by title/author
 * (Calibre sort columns), so the whole series is fetched at once and sorted
 * by `series_index` client-side. Series are small (rarely more than a few
 * dozen books), so this stays cheap.
 */
export const toBookQuery = (
	filter: BookGridFilter,
	pageIndex: number,
	pageSize: number = BOOK_PAGE_SIZE,
): LibraryBookQuery => ({
	...toBookFilter(filter),
	include_book_ids: filter.includeBookIds ?? [],
	exclude_book_ids: filter.excludeBookIds ?? [],
	source_shelf_id: filter.sourceShelfId ?? null,
	draft_source_feeds: filter.draftSourceFeeds ?? [],
	narrow:
		filter.narrow === undefined || filter.narrow === null
			? null
			: toBookFilter(filter.narrow),
	sort: SORT_ORDER_TO_BACKEND[filter.sortOrder],
	limit: fetchedWhole(filter) ? null : pageSize,
	offset: fetchedWhole(filter) ? 0 : pageIndex * pageSize,
});

/** A grid filter's filters, as the backend takes them. */
export const toBookFilter = (
	filter: BookGridFilter,
): Required<LibraryBookFilter> => ({
	text: normalizedText(filter),
	author_ids: filter.authorIds,
	series_ids: filter.seriesIds,
	tag_ids: filter.tagIds,
	publisher_ids: filter.publisherIds,
	languages: filter.languages ?? [],
	formats: filter.formats ?? [],
	excluded_author_ids: filter.excludedAuthorIds ?? [],
	excluded_series_ids: filter.excludedSeriesIds ?? [],
	excluded_tag_ids: filter.excludedTagIds ?? [],
	excluded_publisher_ids: filter.excludedPublisherIds ?? [],
	excluded_languages: filter.excludedLanguages ?? [],
	excluded_formats: filter.excludedFormats ?? [],
	only_included: filter.onlyIncluded === true,
	// None alone combines by any too: its field's other values then stay
	// on offer in the Filter menu, as they do once one is ticked beside it.
	match_any: [
		...new Set([...(filter.matchAny ?? []), ...(filter.emptyFields ?? [])]),
	].map((field) => LIST_FIELD_TO_BACKEND[field]),
	empty_fields: (filter.emptyFields ?? []).map(
		(field) => LIST_FIELD_TO_BACKEND[field],
	),
	excluded_empty_fields: (filter.excludedEmptyFields ?? []).map(
		(field) => LIST_FIELD_TO_BACKEND[field],
	),
	sequence: filter.sequence ?? null,
	read_state: filter.readState ?? null,
	hide_read: filter.hideRead,
	rules: hasRules(filter) ? toRules(filter.rules as FilterExpression) : null,
});

/** A series, or an author by series, comes back as one page: page 0. */
export const fetchedWhole = (filter: BookGridFilter): boolean =>
	filter.seriesIds.length > 0 || filter.bySeries === true;

/**
 * Attaches the shelf or place baseline when the current filter narrows it.
 * Without narrowing, facets of the query are already the baseline's.
 */
export const withBaseFilter = (
	filter: BookGridFilter,
	base: BookGridFilter | null,
): BookGridFilter => {
	if (base === null) return filter;
	const same =
		filter.narrow === undefined || filter.narrow === null
			? (filter.sourceShelfId ?? null) === (base.sourceShelfId ?? null) &&
				JSON.stringify(filter.draftSourceFeeds ?? []) ===
					JSON.stringify(base.draftSourceFeeds ?? []) &&
				JSON.stringify(toBookFilter(filter)) ===
					JSON.stringify(toBookFilter(base))
			: false;
	return same ? filter : { ...filter, baseFilter: base };
};

/** The shelf or place baseline a view's sidecars count against. */
const viewBaseFilter = (filter: BookGridFilter): BookGridFilter | null => {
	if (filter.baseFilter !== undefined && filter.baseFilter !== null)
		return filter.baseFilter;
	return filter.narrow !== undefined && filter.narrow !== null
		? { ...filter, narrow: null, baseFilter: null }
		: null;
};

/** The opt-in sidecars requested on a view's first page. */
export const bookViewPageIncludes = (
	filter: BookGridFilter,
): BookViewInclude[] => {
	const include: BookViewInclude[] = ["Facets", "FilterFields"];
	if (viewBaseFilter(filter) !== null) {
		include.push("BaseTotal", "BaseFacets");
	}
	return include;
};

export interface BookViewPageOptions {
	/** The previous page's next_cursor for sequential scrolling. */
	cursor?: string | null;
	include?: BookViewInclude[];
	pageSize?: number;
}

/** One BookView request: a page of books plus only the requested sidecars. */
export const toBookViewQuery = (
	filter: BookGridFilter,
	pageIndex: number,
	{
		cursor = null,
		include = [],
		pageSize = BOOK_PAGE_SIZE,
	}: BookViewPageOptions = {},
): BookViewQuery => {
	const base = viewBaseFilter(filter);
	const wantsBase =
		base !== null &&
		(include.includes("BaseTotal") || include.includes("BaseFacets"));
	return {
		query: toBookQuery(filter, pageIndex, pageSize),
		...(wantsBase && base !== null
			? { base_query: { ...toBookQuery(base, 0), limit: 0 } }
			: {}),
		...(cursor !== null && cursor.length > 0 ? { cursor } : {}),
		include,
	};
};

const canonicalJson = (value: unknown): string => {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value !== null && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, entry]) => entry !== undefined)
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
		return `{${entries.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
};

/** A canonical key for coalescing identical in-flight BookView requests. */
export const bookViewRequestKey = (request: BookViewQuery): string =>
	canonicalJson(request);

/**
 * Page indices covering the inclusive item-index range [start, end].
 * The range is clamped to [0, total) when the total is known; an unknown
 * total (nothing fetched yet) clamps nothing so page 0 can be requested.
 */
export const pagesCoveringRange = (
	start: number,
	end: number,
	pageSize: number = BOOK_PAGE_SIZE,
	total: number | null = null,
): number[] => {
	const clampedStart = Math.max(start, 0);
	const clampedEnd = total === null ? end : Math.min(end, total - 1);
	if (clampedEnd < clampedStart) return [];

	const firstPage = Math.floor(clampedStart / pageSize);
	const lastPage = Math.floor(clampedEnd / pageSize);
	const pages: number[] = [];
	for (let page = firstPage; page <= lastPage; page++) {
		pages.push(page);
	}
	return pages;
};

/** One filter combination's pages and the BookView sidecars from its page 0. */
export interface PagedBookCache {
	/** Serialized [`BookGridFilter`] the pages belong to. */
	key: string;
	/**
	 * Monotonic stamp for library writes and reloads. Fetch results may only
	 * land while their key is current and the generation they started under
	 * is still current; mutations and reloads bump it to drop stale pages.
	 */
	generation: number;
	/** Total matches for the filter; null until the first page lands. */
	total: number | null;
	/** Sparse page-index → fetched books. */
	pages: ReadonlyMap<number, LibraryBook[]>;
	/** Pages still shown from before an invalidation, waiting to refetch. */
	stale: ReadonlySet<number>;
	/** Facet counts of the effective query, from page 0. */
	facets: LibraryBookFacets | null;
	/** Facet counts of the shelf/place baseline, from page 0. */
	baseFacets: LibraryBookFacets | null;
	/** Total matches of the shelf/place baseline, from page 0. */
	baseTotal: number | null;
	/** Filter fields with values in the effective query, from page 0. */
	filterFields: BookListField[] | null;
	/** Each fetched page's opaque next_cursor, when the server sent one. */
	nextCursors: ReadonlyMap<number, string | null>;
}

export const emptyBookCache = (
	key: string,
	generation: number,
): PagedBookCache => ({
	key,
	generation,
	total: null,
	pages: new Map(),
	stale: new Set(),
	facets: null,
	baseFacets: null,
	baseTotal: null,
	filterFields: null,
	nextCursors: new Map(),
});

/**
 * The cache to use for a (possibly new) filter key: the same cache when the
 * key matches, otherwise a fresh empty cache under the same generation.
 * Generation is reserved for library writes and reloads, not filter-key
 * switches; results for a retired key are already dropped by key.
 */
export const cacheForKey = (
	cache: PagedBookCache,
	key: string,
): PagedBookCache =>
	cache.key === key ? cache : emptyBookCache(key, cache.generation);

/**
 * Marks every fetched page stale and bumps the generation (cancelling
 * in-flight fetches). Stale pages stay on screen until their refetch lands,
 * so the grid neither blanks nor changes height after a mutation.
 */
export const invalidateBookCache = (cache: PagedBookCache): PagedBookCache => ({
	key: cache.key,
	generation: cache.generation + 1,
	total: cache.total,
	pages: cache.pages,
	stale: new Set(cache.pages.keys()),
	facets: cache.facets,
	baseFacets: cache.baseFacets,
	baseTotal: cache.baseTotal,
	filterFields: cache.filterFields,
	nextCursors: new Map(),
});

/** Pages of `wanted` that need fetching: never fetched, or stale. */
export const pagesToFetch = (
	cache: PagedBookCache,
	wanted: number[],
): number[] =>
	wanted.filter(
		(pageIndex) => !cache.pages.has(pageIndex) || cache.stale.has(pageIndex),
	);

export interface FetchedBookPage {
	key: string;
	generation: number;
	pageIndex: number;
	items: LibraryBook[];
	total: number;
	nextCursor?: string | null;
	facets?: LibraryBookFacets | null;
	baseFacets?: LibraryBookFacets | null;
	baseTotal?: number | null;
	filterFields?: BookListField[] | null;
}

/**
 * Lands one fetched page. Results from a superseded key or generation are
 * dropped (the cache is returned unchanged).
 */
export const applyBookPage = (
	cache: PagedBookCache,
	fetched: FetchedBookPage,
): PagedBookCache => {
	if (fetched.key !== cache.key || fetched.generation !== cache.generation) {
		return cache;
	}
	const pages = new Map(cache.pages);
	pages.set(fetched.pageIndex, fetched.items);
	const stale = new Set(cache.stale);
	stale.delete(fetched.pageIndex);
	const nextCursors = new Map(cache.nextCursors);
	if (fetched.nextCursor !== undefined) {
		nextCursors.set(fetched.pageIndex, fetched.nextCursor);
	}
	return {
		...cache,
		total: fetched.total,
		pages,
		stale,
		nextCursors,
		...(fetched.facets !== undefined ? { facets: fetched.facets } : {}),
		...(fetched.baseFacets !== undefined
			? { baseFacets: fetched.baseFacets }
			: {}),
		...(fetched.baseTotal !== undefined
			? { baseTotal: fetched.baseTotal }
			: {}),
		...(fetched.filterFields !== undefined
			? { filterFields: fetched.filterFields }
			: {}),
	};
};

/**
 * A frozen view of the last successfully resolved query: the flattened book
 * list and the total it reported. Used for stale-while-revalidate rendering
 * so the grid never blanks between keystrokes.
 */
/**
 * Whether two serialized filters show the same place: the same author or
 * series, shelved the same way. Only then may one's books stand in for the
 * other's while they load; another place's books would land in the wrong
 * layout and jump.
 */
export const samePlace = (keyA: string, keyB: string): boolean => {
	const place = (key: string): string => {
		try {
			const parts: unknown = JSON.parse(key);
			return Array.isArray(parts) ? JSON.stringify([parts[1], parts[9]]) : key;
		} catch {
			return key;
		}
	};
	return place(keyA) === place(keyB);
};

export interface BookSnapshot {
	/** Serialized filter key the snapshot belongs to. */
	key: string;
	items: (LibraryBook | undefined)[];
	total: number;
}

/**
 * Returns an updated snapshot if the cache has resolved data worth
 * preserving (non-null total), otherwise returns the existing snapshot
 * unchanged. Call this after every `applyBookPage`.
 *
 * When the cache has `total === null` (new key not yet fetched), the previous
 * snapshot is returned as-is so the grid can keep showing stale results.
 */
export const advanceSnapshot = (
	cache: PagedBookCache,
	current: BookSnapshot | null,
): BookSnapshot | null => {
	if (cache.total === null) return current;
	return { key: cache.key, items: sparseBookItems(cache), total: cache.total };
};

/**
 * The cache flattened to the grid's indexed-array shape: length `total`,
 * `undefined` holes where pages have not been fetched.
 */
export const sparseBookItems = (
	cache: PagedBookCache,
	pageSize: number = BOOK_PAGE_SIZE,
): (LibraryBook | undefined)[] => {
	const total = cache.total ?? 0;
	const items = new Array<LibraryBook | undefined>(total).fill(undefined);
	for (const [pageIndex, pageItems] of cache.pages) {
		const offset = pageIndex * pageSize;
		for (let i = 0; i < pageItems.length; i++) {
			const index = offset + i;
			if (index >= total) break;
			items[index] = pageItems[i];
		}
	}
	return items;
};

/** Series-order comparator (used when a series filter is active). */
export const compareBySeriesIndex = (
	a: LibraryBook,
	b: LibraryBook,
): number => {
	const indexA = a.series_index ?? Number.POSITIVE_INFINITY;
	const indexB = b.series_index ?? Number.POSITIVE_INFINITY;
	if (indexA !== indexB) return indexA - indexB;
	return a.title.localeCompare(b.title);
};

/**
 * The books the grid shows: the live cache once its query has resolved,
 * the last resolved snapshot while a new one is on its way.
 */
export const shownBookItems = (
	cache: PagedBookCache,
	snapshot: BookSnapshot | null,
): (LibraryBook | undefined)[] =>
	cache.total !== null ? sparseBookItems(cache) : (snapshot?.items ?? []);
