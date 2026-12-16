import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import { bookCoverProps } from "@/lib/covers/book-cover";
import {
	ALL_BOOKS_FILTER,
	advanceSnapshot,
	applyBookPage,
	BOOK_PAGE_SIZE,
	bookViewPageIncludes,
	bookViewRequestKey,
	type BookGridFilter,
	cacheForKey,
	compareBySeriesIndex,
	emptyBookCache,
	invalidateBookCache,
	pagesCoveringRange,
	pagesToFetch,
	samePlace,
	serializeBookFilter,
	sparseBookItems,
	toBookQuery,
	toBookViewQuery,
	withBaseFilter,
} from "./book-page-cache";

const book = (id: string, extra: Partial<LibraryBook> = {}): LibraryBook => ({
	id,
	uuid: null,
	title: `Book ${id}`,
	author_list: [],
	tag_list: [],
	sortable_title: null,
	file_list: [],
	cover_image: null,
	identifier_list: [],
	description: null,
	is_read: false,
	series: null,
	series_index: null,
	language_list: [],
	added_at: "2025-03-12T10:00:00Z",
	...extra,
});

const filter = (overrides: Partial<BookGridFilter> = {}): BookGridFilter => ({
	text: "",
	authorIds: [],
	seriesIds: [],
	tagIds: [],
	publisherIds: [],
	hideRead: false,
	sortOrder: "authorAz",
	...overrides,
});

describe("serializeBookFilter", () => {
	it("treats empty and whitespace-only text as the same key", () => {
		expect(serializeBookFilter(filter({ text: "" }))).toBe(
			serializeBookFilter(filter({ text: "   " })),
		);
	});

	it("trims text so padding does not fork the cache", () => {
		expect(serializeBookFilter(filter({ text: " dune " }))).toBe(
			serializeBookFilter(filter({ text: "dune" })),
		);
	});

	it("changes when any filter dimension changes", () => {
		const base = serializeBookFilter(filter());
		expect(serializeBookFilter(filter({ text: "dune" }))).not.toBe(base);
		expect(serializeBookFilter(filter({ authorIds: ["7"] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ seriesIds: [3] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ tagIds: [4] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ publisherIds: [5] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ hideRead: true }))).not.toBe(base);
		expect(serializeBookFilter(filter({ sortOrder: "nameZa" }))).not.toBe(base);
		expect(serializeBookFilter(filter({ languages: ["fra"] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ formats: ["EPUB"] }))).not.toBe(base);
		expect(serializeBookFilter(filter({ sequence: "Standalone" }))).not.toBe(
			base,
		);
		expect(serializeBookFilter(filter({ readState: "Read" }))).not.toBe(base);
	});

	it("ignores the order of values in a list", () => {
		expect(serializeBookFilter(filter({ tagIds: [4, 7] }))).toBe(
			serializeBookFilter(filter({ tagIds: [7, 4] })),
		);
		expect(serializeBookFilter(filter({ tagIds: [4, 7] }))).not.toBe(
			serializeBookFilter(filter({ tagIds: [4] })),
		);
	});

	it("treats a missing new filter like a null one", () => {
		const explicit = filter({
			languages: [],
			formats: [],
			sequence: null,
			readState: null,
		});
		expect(serializeBookFilter(filter())).toBe(serializeBookFilter(explicit));
	});
});

describe("toBookQuery", () => {
	it("sends left-out values and any of, and keys them apart", () => {
		const narrowed = filter({
			tagIds: [1, 2],
			excludedTagIds: [3],
			excludedLanguages: ["fra"],
			matchAny: ["tags"],
		});
		expect(toBookQuery(narrowed, 0)).toMatchObject({
			tag_ids: [1, 2],
			excluded_tag_ids: [3],
			excluded_languages: ["fra"],
			match_any: ["Tags"],
		});
		expect(serializeBookFilter(narrowed)).not.toBe(
			serializeBookFilter(filter({ tagIds: [1, 2] })),
		);
		expect(
			serializeBookFilter(filter({ tagIds: [1, 2], matchAny: ["tags"] })),
		).not.toBe(serializeBookFilter(filter({ tagIds: [1, 2] })));
		// Views from before keep their keys.
		expect(serializeBookFilter(filter({ excludedTagIds: [] }))).toBe(
			serializeBookFilter(filter()),
		);
	});

	it("sends a shelf's own books, and keys them apart", () => {
		const shelf = filter({
			tagIds: [1],
			includeBookIds: ["7"],
			excludeBookIds: ["9", "8"],
		});
		expect(toBookQuery(shelf, 0)).toMatchObject({
			include_book_ids: ["7"],
			exclude_book_ids: ["9", "8"],
		});
		expect(serializeBookFilter(shelf)).not.toBe(
			serializeBookFilter(filter({ tagIds: [1] })),
		);
		expect(serializeBookFilter(filter({ excludeBookIds: ["8", "9"] }))).toBe(
			serializeBookFilter(filter({ excludeBookIds: ["9", "8"] })),
		);
		expect(serializeBookFilter(filter({ includeBookIds: [] }))).toBe(
			serializeBookFilter(filter()),
		);
		expect(toBookQuery(filter(), 0)).toMatchObject({
			include_book_ids: [],
			exclude_book_ids: [],
		});
	});

	it("sends only_included for a manual shelf, and keys it apart when true", () => {
		const manual = filter({ onlyIncluded: true });
		expect(toBookQuery(manual, 0)).toMatchObject({
			only_included: true,
			include_book_ids: [],
		});
		expect(toBookQuery(filter({ onlyIncluded: false }), 0)).toMatchObject({
			only_included: false,
		});
		expect(serializeBookFilter(manual)).not.toBe(serializeBookFilter(filter()));
		// Views from before keep their keys when false or omitted.
		expect(serializeBookFilter(filter({ onlyIncluded: false }))).toBe(
			serializeBookFilter(filter()),
		);
		expect(
			serializeBookFilter(
				filter({ onlyIncluded: true, includeBookIds: ["7"] }),
			),
		).not.toBe(serializeBookFilter(filter({ includeBookIds: ["7"] })));
	});

	it("maps page index to limit/offset and sort keys to backend orders", () => {
		const query = toBookQuery(filter({ sortOrder: "nameZa" }), 3, 50);
		expect(query).toMatchObject({
			text: null,
			sort: "TitleDesc",
			limit: 50,
			offset: 150,
		});
	});

	it("maps every sort order", () => {
		expect(toBookQuery(filter({ sortOrder: "nameAz" }), 0).sort).toBe(
			"TitleAsc",
		);
		expect(toBookQuery(filter({ sortOrder: "nameZa" }), 0).sort).toBe(
			"TitleDesc",
		);
		expect(toBookQuery(filter({ sortOrder: "authorAz" }), 0).sort).toBe(
			"AuthorAsc",
		);
		expect(toBookQuery(filter({ sortOrder: "authorZa" }), 0).sort).toBe(
			"AuthorDesc",
		);
		expect(toBookQuery(filter({ sortOrder: "addedNewest" }), 0).sort).toBe(
			"AddedDesc",
		);
		expect(toBookQuery(filter({ sortOrder: "addedOldest" }), 0).sort).toBe(
			"AddedAsc",
		);
	});

	it("nullifies blank text and passes trimmed text through", () => {
		expect(toBookQuery(filter({ text: "  " }), 0).text).toBeNull();
		expect(toBookQuery(filter({ text: " dune " }), 0).text).toBe("dune");
	});

	it("passes tag and publisher filters through, paged as usual", () => {
		const query = toBookQuery(
			filter({ tagIds: [4], publisherIds: [5] }),
			2,
			50,
		);
		expect(query.tag_ids).toEqual([4]);
		expect(query.publisher_ids).toEqual([5]);
		expect(query.limit).toBe(50);
		expect(query.offset).toBe(100);
	});

	it("passes language, format, sequence and read state through", () => {
		const query = toBookQuery(
			filter({
				languages: ["fra"],
				formats: ["EPUB"],
				sequence: "FirstInSeries",
				readState: "Unread",
			}),
			1,
			50,
		);
		expect(query).toMatchObject({
			languages: ["fra"],
			formats: ["EPUB"],
			sequence: "FirstInSeries",
			read_state: "Unread",
			limit: 50,
			offset: 50,
		});
		expect(toBookQuery(ALL_BOOKS_FILTER, 0)).toMatchObject({
			languages: [],
			formats: [],
			sequence: null,
			read_state: null,
		});
	});

	it("fetches a whole series as one unbounded page", () => {
		const query = toBookQuery(filter({ seriesIds: [9] }), 2, 50);
		expect(query.series_ids).toEqual([9]);
		expect(query.limit).toBeNull();
		expect(query.offset).toBe(0);
	});
});

describe("pagesCoveringRange", () => {
	it("keeps an initial desktop viewport inside one 150-book page", () => {
		expect(BOOK_PAGE_SIZE).toBe(150);
		expect(toBookQuery(ALL_BOOKS_FILTER, 0).limit).toBe(150);
		// A 1440x900 viewport with 5 rows of overscan each side.
		expect(pagesCoveringRange(0, 149)).toEqual([0]);
		expect(pagesCoveringRange(150, 150)).toEqual([1]);
	});

	it("maps an index range to the pages containing it", () => {
		expect(pagesCoveringRange(0, 99, 100)).toEqual([0]);
		expect(pagesCoveringRange(99, 100, 100)).toEqual([0, 1]);
		expect(pagesCoveringRange(250, 460, 100)).toEqual([2, 3, 4]);
	});

	it("clamps to the known total", () => {
		expect(pagesCoveringRange(80, 500, 100, 120)).toEqual([0, 1]);
		expect(pagesCoveringRange(200, 300, 100, 120)).toEqual([]);
	});

	it("does not clamp the end while the total is unknown", () => {
		expect(pagesCoveringRange(0, 150, 100, null)).toEqual([0, 1]);
	});

	it("returns no pages for empty or negative ranges", () => {
		expect(pagesCoveringRange(10, 5, 100)).toEqual([]);
		expect(pagesCoveringRange(-20, -1, 100)).toEqual([]);
		expect(pagesCoveringRange(0, 10, 100, 0)).toEqual([]);
	});

	it("clamps negative starts to page zero", () => {
		expect(pagesCoveringRange(-5, 10, 100)).toEqual([0]);
	});
});

describe("cacheForKey", () => {
	it("keeps the cache when the key is unchanged", () => {
		const cache = emptyBookCache("a", 1);
		expect(cacheForKey(cache, "a")).toBe(cache);
	});

	it("starts an empty cache under the same generation for a new key", () => {
		const cache = applyBookPage(emptyBookCache("a", 1), {
			key: "a",
			generation: 1,
			pageIndex: 0,
			items: [book("1")],
			total: 1,
		});
		const next = cacheForKey(cache, "b");
		expect(next.key).toBe("b");
		expect(next.generation).toBe(1);
		expect(next.total).toBeNull();
		expect(next.pages.size).toBe(0);
	});
});

describe("applyBookPage / generation invalidation", () => {
	const loaded = () =>
		applyBookPage(emptyBookCache("a", 1), {
			key: "a",
			generation: 1,
			pageIndex: 0,
			items: [book("1"), book("2")],
			total: 5,
		});

	it("lands a page and learns the total", () => {
		const cache = loaded();
		expect(cache.total).toBe(5);
		expect(cache.pages.get(0)?.map((b) => b.id)).toEqual(["1", "2"]);
	});

	it("drops results from a superseded key", () => {
		const cache = loaded();
		const next = applyBookPage(cache, {
			key: "b",
			generation: 1,
			pageIndex: 1,
			items: [book("9")],
			total: 9,
		});
		expect(next).toBe(cache);
	});

	it("drops results from a superseded generation", () => {
		const invalidated = invalidateBookCache(loaded());
		const next = applyBookPage(invalidated, {
			key: "a",
			generation: 1, // started before the invalidation
			pageIndex: 0,
			items: [book("stale")],
			total: 5,
		});
		expect(next).toBe(invalidated);
		expect(next.stale.has(0)).toBe(true);
	});

	it("invalidation keeps pages on screen as stale, with the key and total", () => {
		const before = loaded();
		const cache = invalidateBookCache(before);
		expect(cache.key).toBe("a");
		expect(cache.generation).toBe(2);
		expect(cache.total).toBe(5);
		expect(cache.pages).toBe(before.pages);
		expect([...cache.stale]).toEqual([...before.pages.keys()]);
		expect(pagesToFetch(cache, [0, 1])).toEqual([0, 1]);
		expect(pagesToFetch(before, [0, 1])).toEqual([1]);
	});

	it("accepts pages fetched under the post-invalidation generation", () => {
		const cache = invalidateBookCache(loaded());
		const next = applyBookPage(cache, {
			key: "a",
			generation: 2,
			pageIndex: 0,
			items: [book("fresh")],
			total: 4,
		});
		expect(next.total).toBe(4);
		expect(next.pages.get(0)?.[0]?.id).toBe("fresh");
		expect(next.stale.has(0)).toBe(false);
	});
});

describe("sparseBookItems", () => {
	it("places pages at their flat offsets and leaves holes undefined", () => {
		let cache = emptyBookCache("a", 1);
		cache = applyBookPage(cache, {
			key: "a",
			generation: 1,
			pageIndex: 1,
			items: [book("3"), book("4")],
			total: 5,
		});
		const items = sparseBookItems(cache, 2);
		expect(items).toHaveLength(5);
		expect(items[0]).toBeUndefined();
		expect(items[1]).toBeUndefined();
		expect(items[2]?.id).toBe("3");
		expect(items[3]?.id).toBe("4");
		expect(items[4]).toBeUndefined();
	});

	it("is empty while the total is unknown", () => {
		expect(sparseBookItems(emptyBookCache("a", 1))).toEqual([]);
	});

	it("ignores items beyond the total (shrunk filter results)", () => {
		let cache = emptyBookCache("a", 1);
		cache = applyBookPage(cache, {
			key: "a",
			generation: 1,
			pageIndex: 0,
			items: [book("1"), book("2"), book("3")],
			total: 2,
		});
		expect(sparseBookItems(cache, BOOK_PAGE_SIZE)).toHaveLength(2);
	});

	it("supports an oversized series page at page zero", () => {
		let cache = emptyBookCache("a", 1);
		cache = applyBookPage(cache, {
			key: "a",
			generation: 1,
			pageIndex: 0,
			items: [book("1"), book("2"), book("3")],
			total: 3,
		});
		// Page size 2, but the series special case lands everything in page 0.
		const items = sparseBookItems(cache, 2);
		expect(items.map((item) => item?.id)).toEqual(["1", "2", "3"]);
	});
});

describe("advanceSnapshot (stale-while-revalidate)", () => {
	const loadedCache = () => {
		const c = emptyBookCache("a", 1);
		return applyBookPage(c, {
			key: "a",
			generation: 1,
			pageIndex: 0,
			items: [book("1"), book("2")],
			total: 2,
		});
	};

	it("returns null for an unresolved cache with no prior snapshot", () => {
		expect(advanceSnapshot(emptyBookCache("a", 1), null)).toBeNull();
	});

	it("preserves an existing snapshot while a new key has no total yet", () => {
		const snapshot = {
			key: "a",
			items: [book("1")],
			total: 1,
		};
		const transitioning = emptyBookCache("b", 2); // new key, not yet resolved
		const result = advanceSnapshot(transitioning, snapshot);
		expect(result).toBe(snapshot); // unchanged
	});

	it("creates a snapshot once the cache resolves", () => {
		const cache = loadedCache();
		const snapshot = advanceSnapshot(cache, null);
		expect(snapshot).not.toBeNull();
		expect(snapshot?.key).toBe("a");
		expect(snapshot?.total).toBe(2);
		expect(snapshot?.items).toHaveLength(2);
	});

	it("refreshes the snapshot when the same key gets new pages", () => {
		const first = advanceSnapshot(loadedCache(), null);
		// Second page arrives for the same key
		let cache = loadedCache();
		cache = applyBookPage(cache, {
			key: "a",
			generation: 1,
			pageIndex: 1,
			items: [book("3")],
			total: 3,
		});
		const second = advanceSnapshot(cache, first);
		expect(second?.total).toBe(3);
		expect(second?.items).toHaveLength(3);
		expect(second?.key).toBe("a");
	});

	it("replaces an old-key snapshot when a new key resolves", () => {
		const oldSnapshot = advanceSnapshot(loadedCache(), null);
		// New key resolves immediately (e.g. first page arrives)
		const newCache = applyBookPage(emptyBookCache("b", 2), {
			key: "b",
			generation: 2,
			pageIndex: 0,
			items: [book("x")],
			total: 1,
		});
		const result = advanceSnapshot(newCache, oldSnapshot);
		expect(result?.key).toBe("b");
		expect(result?.total).toBe(1);
	});

	it("a key transition does not blank: snapshot from key A is held while key B is in flight", () => {
		// Simulate: key A has data -> key changes to B (unresolved) -> snapshot stays at A
		const cacheA = loadedCache();
		const snapshotA = advanceSnapshot(cacheA, null);
		expect(snapshotA).not.toBeNull();

		// cacheForKey produces an empty cache for key B
		const cacheB = cacheForKey(cacheA, "b");
		expect(cacheB.total).toBeNull();

		// advanceSnapshot keeps the A snapshot while B is unresolved
		const snapshotDuring = advanceSnapshot(cacheB, snapshotA);
		expect(snapshotDuring).toBe(snapshotA);
		expect(snapshotDuring?.key).toBe("a");
	});
});

describe("compareBySeriesIndex", () => {
	it("orders by series index, pushing index-less books last", () => {
		const books = [
			book("c", { series_index: null }),
			book("b", { series_index: 2 }),
			book("a", { series_index: 1 }),
		];
		expect([...books].sort(compareBySeriesIndex).map((b) => b.id)).toEqual([
			"a",
			"b",
			"c",
		]);
	});

	it("breaks index ties by title", () => {
		const books = [
			book("z", { title: "Zeta", series_index: 1 }),
			book("a", { title: "Alpha", series_index: 1 }),
		];
		expect([...books].sort(compareBySeriesIndex).map((b) => b.id)).toEqual([
			"a",
			"z",
		]);
	});
});

describe("samePlace", () => {
	const key = (overrides: Partial<BookGridFilter>) =>
		serializeBookFilter({ ...ALL_BOOKS_FILTER, ...overrides });

	it("matches filters and searches within one place", () => {
		expect(
			samePlace(
				key({ authorIds: ["a1"], bySeries: true }),
				key({ authorIds: ["a1"], bySeries: true, hideRead: true, text: "x" }),
			),
		).toBe(true);
		expect(samePlace(key({}), key({ languages: ["fra"] }))).toBe(true);
	});

	it("tells places apart", () => {
		expect(
			samePlace(
				key({ authorIds: ["a1"], bySeries: true }),
				key({ seriesIds: [3] }),
			),
		).toBe(false);
		expect(samePlace(key({ seriesIds: [3] }), key({ seriesIds: [4] }))).toBe(
			false,
		);
		expect(samePlace(key({}), key({ authorIds: ["a1"] }))).toBe(false);
	});
});

describe("grid cover props while thumbnails load", () => {
	const withCover = book("1", {
		cover_image: {
			kind: "Remote",
			local_path: null,
			url: "https://citadel.test/api/v0/books/1/cover",
		},
	});

	it("shows a placeholder instead of the full cover URL before a thumbnail lands", () => {
		expect(bookCoverProps(withCover).src).toBeUndefined();
	});

	it("uses the thumbnail descriptor once it arrives", () => {
		const thumb = {
			book_id: "1",
			url: "https://citadel.test/api/v0/covers/thumb-1.jpg",
			width: 300,
			height: 450,
			cover_colors: {
				palette: null,
				thumbhash: "abc",
			},
		};
		expect(bookCoverProps(withCover, thumb)).toMatchObject({
			src: thumb.url,
			sizeHint: thumb,
			coverColors: thumb.cover_colors,
		});
	});

	it("lets full-cover views fall back to the full-resolution URL", () => {
		expect(bookCoverProps(withCover, undefined, { fullCover: true }).src).toBe(
			"https://citadel.test/api/v0/books/1/cover",
		);
	});
});

describe("rules in cache keys and queries", () => {
	const rules = {
		match: "any" as const,
		items: [
			{
				kind: "condition" as const,
				field: "tags" as const,
				verb: "anyOf" as const,
				values: [2, 1],
			},
		],
	};
	const reordered = {
		match: "any" as const,
		items: [
			{
				kind: "condition" as const,
				field: "tags" as const,
				verb: "anyOf" as const,
				values: [1, 2],
			},
		],
	};

	it("keeps flat cache keys unchanged", () => {
		expect(serializeBookFilter(filter({ tagIds: [1] }))).toBe(
			serializeBookFilter(filter({ tagIds: [1], rules: null })),
		);
	});

	it("includes a canonical form only when rules are present", () => {
		const base = serializeBookFilter(filter({ tagIds: [1] }));
		expect(serializeBookFilter(filter({ tagIds: [1], rules }))).not.toBe(base);
		expect(serializeBookFilter(filter({ tagIds: [1], rules }))).toBe(
			serializeBookFilter(filter({ tagIds: [1], rules: reordered })),
		);
	});

	it("sends rules as the binding's FilterExpression", () => {
		expect(toBookQuery(filter({ rules }), 0).rules).toEqual({
			match: "Any",
			items: [
				{
					kind: "Condition",
					field: "List",
					list: "Tags",
					operator: "AnyOf",
					values: [2, 1],
					none: false,
				},
			],
		});
	});
});

describe("book view queries", () => {
	it("requests sidecars and the baseline only on page zero with a cursor", () => {
		const base = filter({ tagIds: [4] });
		const narrowed = { ...base, narrow: filter({ hideRead: true }) };
		const view = withBaseFilter(narrowed, base);
		expect(view.baseFilter).toBe(base);
		expect(bookViewPageIncludes(view)).toEqual([
			"Facets",
			"FilterFields",
			"BaseTotal",
			"BaseFacets",
		]);
		const first = toBookViewQuery(view, 0, {
			include: bookViewPageIncludes(view),
		});
		expect(first.base_query).toMatchObject({ tag_ids: [4] });
		expect(first.cursor).toBeUndefined();
		const scroll = toBookViewQuery(view, 1, {
			cursor: "cursor-1",
			include: [],
		});
		expect(scroll).toMatchObject({ cursor: "cursor-1", include: [] });
		expect(scroll.base_query).toBeUndefined();
		expect(scroll.query.offset).toBe(BOOK_PAGE_SIZE);
	});

	it("derives the shelf baseline from narrow without an explicit base", () => {
		const narrowed = filter({
			tagIds: [4],
			narrow: filter({ hideRead: true }),
		});
		expect(
			toBookViewQuery(narrowed, 0, {
				include: bookViewPageIncludes(narrowed),
			}).base_query,
		).toMatchObject({ tag_ids: [4], hide_read: false });
	});

	it("canonicalizes the request key independent of property order", () => {
		const query = toBookQuery(filter(), 0);
		expect(bookViewRequestKey({ query, include: [] })).toBe(
			bookViewRequestKey({ include: [], query }),
		);
	});
});
