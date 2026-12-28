import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookViewResponse, LibraryBookFacets } from "@/bindings";
import { ALL_BOOKS_FILTER, type BookGridFilter } from "@/lib/book-page-cache";
import type { Library, Options } from "@/lib/services/library";

const initClient = vi.fn<(options: Options) => Promise<Library>>();

vi.mock("@/lib/services/library-catalog", () => ({
	libraryCatalog: { open: (options: Options) => initClient(options) },
}));

const PATH_A = "/Users/reader/Library A";
const PATH_B = "/Users/reader/Library B";

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason: unknown) => void;
}

const deferred = <T>(): Deferred<T> => {
	let resolve: (value: T) => void = () => undefined;
	let reject: (reason: unknown) => void = () => undefined;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

const openedPaths = () =>
	initClient.mock.calls.map(([options]) =>
		options.connectionType === "local" ? options.libraryPath : null,
	);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const bookViewResponse = (
	overrides: Partial<BookViewResponse> = {},
): BookViewResponse => ({
	items: [],
	total: 0,
	next_cursor: null,
	base_total: null,
	facets: null,
	base_facets: null,
	filter_fields: null,
	...overrides,
});

const fakeLibrary = () => {
	const fake = {
		listCustomColumns: vi.fn(async () => []),
		getCustomValuesForBook: vi.fn(async (_id: string) => []),
		setCustomValue: vi.fn(
			async (_id: string, _column: number, _value: unknown) => undefined,
		),
		addBookGenres: vi.fn(async (_id: string, _genres: string[]) => undefined),
		setBookCoverFromMetadata: vi.fn(
			async (_id: string, _coverId: string) => undefined,
		),
		setBookCoverFromFile: vi.fn(async (_id: string, _image: Blob) => undefined),
		queryBooks: vi.fn<Library["queryBooks"]>(async () => ({
			items: [],
			total: 250,
		})),
		queryBookView: vi.fn<Library["queryBookView"]>(async () =>
			bookViewResponse({ total: 250 }),
		),
		querySubjectView: vi.fn<Library["querySubjectView"]>(async () => ({
			authors: [],
			series: [],
			tags: [],
			publishers: [],
		})),
		listAuthors: vi.fn(async () => []),
		listSeries: vi.fn(async () => []),
		listTags: vi.fn(async () => []),
		listPublishers: vi.fn(async () => []),
		listCoverThumbnails: vi.fn(async () => []),
		warmCoverThumbnails: vi.fn(async () => []),
		ensureCoverThumbnails: vi.fn(async () => []),
		updateBook: vi.fn(async () => undefined),
		deleteBooks: vi.fn(async (ids: string[]) => ({
			deleted: ids.length,
			folder_failures: [] as string[],
		})),
	};
	return { fake, library: fake as unknown as Library };
};

/** Fresh store module per test: the switch machinery lives in module scope. */
const importStore = async () => {
	vi.resetModules();
	return import("./store");
};

/** Boots the store on library A and returns it ready, with A confirmed. */
const bootOnA = async () => {
	const { useLibraryStore } = await importStore();
	const a = fakeLibrary();
	initClient.mockResolvedValueOnce(a.library);
	await useLibraryStore.getState().actions.initialize(PATH_A);
	expect(useLibraryStore.getState().confirmedLibraryPath).toBe(PATH_A);
	return { useLibraryStore, a };
};

describe("library switch backend restore", () => {
	beforeEach(() => {
		initClient.mockReset();
	});

	it("a cancelled switch refuses reads and writes until the backend is restored", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const { actions } = useLibraryStore.getState();

		const openB = deferred<Library>();
		const restoreA = deferred<Library>();
		initClient
			.mockReturnValueOnce(openB.promise)
			.mockReturnValueOnce(restoreA.promise);

		void actions.initialize(PATH_B);
		void actions.initialize(PATH_A);
		// The superseded shadow's open lands: the backend now points at B.
		openB.resolve(fakeLibrary().library);
		await flush();

		const queriesBefore = a.fake.queryBooks.mock.calls.length;
		const generationBefore = useLibraryStore.getState().bookCache.generation;
		await actions.ensureBookRange(0, 150);
		await expect(actions.updateBook("1", {} as never)).rejects.toThrow(
			"A library switch is in progress",
		);
		expect(a.fake.queryBooks.mock.calls.length).toBe(queriesBefore);
		expect(a.fake.updateBook).not.toHaveBeenCalled();

		restoreA.resolve(a.library);
		await flush();

		expect(openedPaths()).toEqual([PATH_A, PATH_B, PATH_A]);
		expect(useLibraryStore.getState().bookCache.generation).toBe(
			generationBefore + 1,
		);
		await actions.updateBook("1", {} as never);
		expect(a.fake.updateBook).toHaveBeenCalledOnce();
	});

	it("a failed switch restores the confirmed backend even when the open rejects", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const { actions } = useLibraryStore.getState();

		const restoreA = deferred<Library>();
		initClient
			.mockRejectedValueOnce(new Error("Failed to allow library dir"))
			.mockReturnValueOnce(restoreA.promise);

		await actions.initialize(PATH_B);
		await flush();

		const state = useLibraryStore.getState();
		expect(state.confirmedLibraryPath).toBe(PATH_A);
		expect(state.libraryError?.message).toBe("Failed to allow library dir");
		expect(openedPaths().at(-1)).toBe(PATH_A);
		await expect(actions.updateBook("1", {} as never)).rejects.toThrow(
			"A library switch is in progress",
		);

		restoreA.resolve(a.library);
		await flush();

		await actions.updateBook("1", {} as never);
		expect(a.fake.updateBook).toHaveBeenCalledOnce();
	});
});

describe("deleteBooks", () => {
	beforeEach(() => {
		initClient.mockReset();
	});

	it("preserves the visible book cache when deletion is rejected", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const before = useLibraryStore.getState();
		a.fake.deleteBooks.mockRejectedValueOnce(
			new Error("Unsafe book folder path"),
		);
		await expect(before.actions.deleteBooks(["1"])).rejects.toThrow(
			"Unsafe book folder path",
		);
		expect(useLibraryStore.getState().bookCache).toBe(before.bookCache);
		expect(useLibraryStore.getState().coverThumbs).toBe(before.coverThumbs);
	});

	it("refreshes removed records and returns file failures for the warning screen", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const failure = "/library/Author/Book: Permission denied";
		a.fake.deleteBooks.mockResolvedValueOnce({
			deleted: 1,
			folder_failures: [failure],
		});
		const before = useLibraryStore.getState().bookCache.generation;
		const result = await useLibraryStore.getState().actions.deleteBooks(["1"]);
		expect(result).toEqual({ deleted: 1, folder_failures: [failure] });
		expect(useLibraryStore.getState().bookCache.generation).toBeGreaterThan(
			before,
		);
	});

	it("deletes through the library, drops cover thumbs and invalidates the cache", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const thumb = { book_id: "1" } as never;
		useLibraryStore.setState({
			coverThumbs: new Map([
				["1", thumb],
				["2", thumb],
			]),
		});
		const generationBefore = useLibraryStore.getState().bookCache.generation;

		const outcome = await useLibraryStore.getState().actions.deleteBooks(["1"]);

		expect(a.fake.deleteBooks).toHaveBeenCalledWith(["1"]);
		expect(outcome).toEqual({ deleted: 1, folder_failures: [] });
		expect([...useLibraryStore.getState().coverThumbs.keys()]).toEqual(["2"]);
		expect(useLibraryStore.getState().bookCache.generation).toBeGreaterThan(
			generationBefore,
		);
	});
});

describe("setBooksRead", () => {
	beforeEach(() => {
		initClient.mockReset();
	});

	it("writes every book and refreshes the grid once", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const before = useLibraryStore.getState().bookCache.generation;

		await useLibraryStore
			.getState()
			.actions.setBooksRead(["1", "2", "3"], true);

		expect(a.fake.updateBook).toHaveBeenCalledTimes(3);
		expect(a.fake.updateBook).toHaveBeenCalledWith(
			"2",
			expect.objectContaining({ is_read: true, title: null }),
		);
		expect(useLibraryStore.getState().bookCache.generation).toBe(before + 1);
	});
});

describe("selected-library custom fields, genres and covers", () => {
	beforeEach(() => {
		initClient.mockReset();
	});
	it("guards all five entry points while a switch diverts the backend", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const openB = deferred<Library>();
		initClient.mockReturnValueOnce(openB.promise);
		const { actions } = useLibraryStore.getState();
		const switching = actions.initialize(PATH_B);
		for (const operation of [
			() => actions.listCustomColumns(),
			() => actions.getCustomValuesForBook("1"),
			() => actions.setCustomValue("1", 1, null),
			() => actions.addBookGenres("1", ["Fantasy"]),
			() => actions.setBookCoverFromMetadata("1", "cover-1"),
		])
			await expect(operation()).rejects.toThrow("switch is in progress");
		for (const method of [
			a.fake.listCustomColumns,
			a.fake.getCustomValuesForBook,
			a.fake.setCustomValue,
			a.fake.addBookGenres,
			a.fake.setBookCoverFromMetadata,
		])
			expect(method).not.toHaveBeenCalled();
		openB.resolve(fakeLibrary().library);
		await switching;
	});
	it("invalidates after successful writes and preserves caches on failure", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const { actions } = useLibraryStore.getState();
		for (const operation of [
			() => actions.setCustomValue("1", 1, null),
			() => actions.addBookGenres("1", ["Fantasy"]),
			() => actions.setBookCoverFromMetadata("1", "cover-1"),
		]) {
			const generation = useLibraryStore.getState().bookCache.generation;
			await operation();
			expect(useLibraryStore.getState().bookCache.generation).toBeGreaterThan(
				generation,
			);
		}
		a.fake.setCustomValue.mockRejectedValueOnce(new Error("invalid field"));
		const generation = useLibraryStore.getState().bookCache.generation;
		await expect(actions.setCustomValue("1", 1, null)).rejects.toThrow(
			"invalid field",
		);
		expect(useLibraryStore.getState().bookCache.generation).toBe(generation);
	});
	it("discards stale reads and mutation completions after a library switch", async () => {
		const { useLibraryStore, a } = await bootOnA();
		const fields = deferred<[]>();
		const cover = deferred<undefined>();
		a.fake.getCustomValuesForBook.mockReturnValueOnce(fields.promise);
		a.fake.setBookCoverFromMetadata.mockReturnValueOnce(cover.promise);
		const { actions } = useLibraryStore.getState();
		const read = actions.getCustomValuesForBook("1");
		const write = actions.setBookCoverFromMetadata("1", "cover-1");
		const b = fakeLibrary();
		initClient.mockResolvedValueOnce(b.library);
		await actions.initialize(PATH_B);
		const generation = useLibraryStore.getState().bookCache.generation;
		fields.resolve([]);
		cover.resolve(undefined);
		await expect(read).rejects.toThrow("Library changed");
		await expect(write).rejects.toThrow("Library changed");
		expect(useLibraryStore.getState().bookCache.generation).toBe(generation);
		expect(b.fake.setBookCoverFromMetadata).not.toHaveBeenCalled();
	});
});

describe("remote library initialization", () => {
	it("opens remote options without turning the server URL into a local filesystem path", async () => {
		initClient.mockReset();
		const { useLibraryStore, LibraryState } = await importStore();
		const remote = fakeLibrary();
		initClient.mockResolvedValueOnce(remote.library);
		const options: Options = {
			libraryType: "calibre",
			connectionType: "remote",
			url: "https://citadel.example",
		};
		await useLibraryStore.getState().actions.initialize(options);
		expect(initClient).toHaveBeenCalledWith(options);
		expect(useLibraryStore.getState().libraryState).toBe(LibraryState.ready);
		expect(useLibraryStore.getState().library).toBe(remote.library);
		expect(remote.fake.queryBookView).toHaveBeenCalled();
		expect(remote.fake.queryBooks).not.toHaveBeenCalled();
	});
});

describe("setBookFilter", () => {
	beforeEach(() => {
		initClient.mockReset();
	});

	it("switches the key without bumping the library generation", async () => {
		const { useLibraryStore } = await bootOnA();
		const before = useLibraryStore.getState();
		const nextFilter = { ...before.bookFilter, tagIds: [4] };
		before.actions.setBookFilter(nextFilter);
		const after = useLibraryStore.getState();
		expect(after.bookCache.key).not.toBe(before.bookCache.key);
		expect(after.bookCache.generation).toBe(before.bookCache.generation);
		expect(after.bookFilter).toBe(nextFilter);
	});
});

describe.each([
	{ load: "loadAuthors", read: "listAuthors", list: "authors" },
	{ load: "loadSeries", read: "listSeries", list: "series" },
	{ load: "loadTags", read: "listTags", list: "tags" },
	{ load: "loadPublishers", read: "listPublishers", list: "publishers" },
] as const)("$load", ({ load, read, list }) => {
	beforeEach(() => {
		initClient.mockReset();
	});

	/** Starts a load on library A. Each request waits for `answer`. */
	const loadOnA = async () => {
		const { useLibraryStore, a } = await bootOnA();
		const requests: Deferred<never[]>[] = [];
		a.fake[read].mockImplementation(() => {
			const request = deferred<never[]>();
			requests.push(request);
			return request.promise;
		});
		const { actions } = useLibraryStore.getState();
		void actions[load]();
		const answer = async (index: number, names: string[] | Error) => {
			if (names instanceof Error) requests[index]?.reject(names);
			else requests[index]?.resolve(names as never[]);
			await flush();
		};
		const shown = () => {
			const state = useLibraryStore.getState();
			return { items: state[list], loading: state[`${list}Loading`] };
		};
		return { a, actions, answer, shown };
	};

	it("lands after the book filter changes", async () => {
		const { actions, answer, shown } = await loadOnA();
		actions.setBookFilter({ ...ALL_BOOKS_FILTER, tagIds: [4] });
		await answer(0, ["A"]);
		expect(shown()).toEqual({ items: ["A"], loading: false });
	});

	it("keeps loading until the newest of several requests answers", async () => {
		const { actions, answer, shown } = await loadOnA();
		const before = shown();
		// A bulk edit does both: the write refreshes the list, then the caller.
		await actions.updateBook("1", {} as never);
		void actions[load]();
		await answer(0, ["Before the edit"]);
		await answer(1, new Error("Disk error"));
		expect(shown()).toEqual({ ...before, loading: true });
		await answer(2, ["After the edit"]);
		expect(shown()).toEqual({ items: ["After the edit"], loading: false });
	});

	it.each([
		"cancelled",
		"failed",
	])("starts again once a %s switch is restored", async (outcome) => {
		const { a, actions, answer, shown } = await loadOnA();
		const before = shown();
		const openB = deferred<Library>();
		const restoreA = deferred<Library>();
		initClient
			.mockReturnValueOnce(openB.promise)
			.mockReturnValueOnce(restoreA.promise);
		void actions.initialize(PATH_B);
		if (outcome === "cancelled") void actions.initialize(PATH_A);
		openB.reject(new Error("Not a library"));
		await answer(0, ["Maybe from B"]);
		expect(shown()).toEqual({ ...before, loading: true });

		restoreA.resolve(a.library);
		await flush();
		await answer(1, ["A"]);
		expect(shown()).toEqual({ items: ["A"], loading: false });
	});

	it.each([
		"cancelled",
		"failed",
	])("stops when a %s switch can't be restored", async (outcome) => {
		const { actions, answer, shown } = await loadOnA();
		initClient.mockRejectedValue(new Error("Disk unplugged"));
		const switchToB = async () => {
			void actions.initialize(PATH_B);
			if (outcome === "cancelled") void actions.initialize(PATH_A);
			await flush();
		};
		await switchToB();
		await answer(0, ["Maybe from B"]);
		// Not null, or its page would load it again, maybe from B.
		expect(shown()).toEqual({ items: [], loading: false });

		void actions[load]();
		await answer(1, ["A"]);
		void actions[load]();
		await switchToB();
		expect(shown()).toEqual({ items: ["A"], loading: false });
	});

	it.each([
		"switch",
		"reset",
	])("drops an answer from before a library %s", async (change) => {
		const { actions, answer, shown } = await loadOnA();
		if (change === "reset") actions.reset();
		else {
			initClient.mockResolvedValueOnce(fakeLibrary().library);
			await actions.initialize(PATH_B);
		}
		const before = shown();
		expect(before.loading).toBe(false);
		await answer(0, ["A"]);
		expect(shown()).toEqual(before);
	});
});

describe("shelf book views", () => {
	beforeEach(() => {
		initClient.mockReset();
	});

	it("shelf_view_single_batched_request", async () => {
		const { useLibraryStore, a } = await bootOnA();
		a.fake.queryBookView.mockClear();
		const facets: LibraryBookFacets = {
			total: 1,
			has_read_column: true,
			read: 1,
			unread: 0,
			first_in_series: 0,
			in_series: 1,
			standalone: 0,
			languages: [{ value: "fra", count: 1 }],
			formats: [{ value: "EPUB", count: 1 }],
			tags: [{ id: 4, name: "Fantasy", count: 1 }],
			authors: [],
		};
		const baseFacets: LibraryBookFacets = {
			...facets,
			total: 3,
			unread: 3,
		};
		const shelfBase: BookGridFilter = {
			...ALL_BOOKS_FILTER,
			tagIds: [4],
			includeBookIds: ["1"],
			sortOrder: "nameAz",
		};
		const shelfFilter: BookGridFilter = {
			...shelfBase,
			narrow: { ...ALL_BOOKS_FILTER, hideRead: true, sortOrder: "nameAz" },
			baseFilter: shelfBase,
		};
		a.fake.queryBookView.mockResolvedValueOnce(
			bookViewResponse({
				items: [{ id: "1" } as never],
				total: 300,
				next_cursor: "cursor-page-1",
				base_total: 420,
				facets,
				base_facets: baseFacets,
				filter_fields: ["Tags", "Languages"],
			}),
		);
		useLibraryStore.getState().actions.setBookFilter(shelfFilter);
		const { actions } = useLibraryStore.getState();

		await Promise.all([
			actions.ensureBookRange(0, 149),
			actions.ensureBookRange(0, 149),
		]);

		expect(a.fake.queryBookView).toHaveBeenCalledTimes(1);
		const [request] = a.fake.queryBookView.mock.calls[0] ?? [];
		if (request === undefined) throw new Error("missing book view request");
		expect(request.query).toMatchObject({
			tag_ids: [4],
			include_book_ids: ["1"],
			narrow: expect.objectContaining({ hide_read: true }),
		});
		expect(request.base_query).toMatchObject({
			tag_ids: [4],
		});
		expect(request.include).toEqual(
			expect.arrayContaining([
				"Facets",
				"BaseTotal",
				"BaseFacets",
				"FilterFields",
			]),
		);
		expect(request.cursor).toBeUndefined();
		const cache = useLibraryStore.getState().bookCache;
		expect(cache.facets).toEqual(facets);
		expect(cache.baseFacets).toEqual(baseFacets);
		expect(cache.baseTotal).toBe(420);
		expect(cache.filterFields).toEqual(["Tags", "Languages"]);
		expect(cache.nextCursors.get(0)).toBe("cursor-page-1");

		a.fake.queryBookView.mockResolvedValueOnce(
			bookViewResponse({
				items: [{ id: "2" } as never],
				total: 300,
				next_cursor: null,
			}),
		);
		await actions.ensureBookRange(150, 299);

		expect(a.fake.queryBookView).toHaveBeenCalledTimes(2);
		const [pageRequest] = a.fake.queryBookView.mock.calls[1] ?? [];
		if (pageRequest === undefined)
			throw new Error("missing book view page request");
		expect(pageRequest.cursor).toBe("cursor-page-1");
		expect(pageRequest.include).toEqual([]);
		expect(pageRequest.base_query).toBeUndefined();
		expect(pageRequest.query.offset).toBe(150);
	});

	it("falls back to offset when the server rejects a cursor", async () => {
		const { useLibraryStore, a } = await bootOnA();
		a.fake.queryBookView.mockClear();
		const filter: BookGridFilter = {
			...ALL_BOOKS_FILTER,
			sortOrder: "nameAz",
		};
		useLibraryStore.getState().actions.setBookFilter(filter);
		a.fake.queryBookView.mockResolvedValueOnce(
			bookViewResponse({
				items: [{ id: "1" } as never],
				total: 300,
				next_cursor: "stale-cursor",
			}),
		);
		await useLibraryStore.getState().actions.ensureBookRange(0, 149);

		a.fake.queryBookView.mockRejectedValueOnce(
			new Error("Cursor does not match query"),
		);
		a.fake.queryBookView.mockResolvedValueOnce(
			bookViewResponse({
				items: [{ id: "151" } as never],
				total: 300,
			}),
		);
		await useLibraryStore.getState().actions.ensureBookRange(150, 299);

		const calls = a.fake.queryBookView.mock.calls;
		expect(calls).toHaveLength(3);
		expect(calls[1]?.[0].cursor).toBe("stale-cursor");
		expect(calls[1]?.[0].include).toEqual([]);
		expect(calls[2]?.[0].cursor).toBeUndefined();
		expect(calls[2]?.[0].query.offset).toBe(150);
		expect(useLibraryStore.getState().bookCache.pages.get(1)?.[0]?.id).toBe(
			"151",
		);
	});
});

describe("initial browser thumbnails", () => {
	it("seeds requested thumbnails from listCoverThumbnails without re-POSTing them", async () => {
		initClient.mockReset();
		const { useLibraryStore } = await importStore();
		const remote = fakeLibrary();
		const book = {
			id: "7",
			cover_image: {
				kind: "Remote",
				local_path: null,
				url: "https://citadel.example/api/v0/books/7/cover",
			},
		};
		const thumb = {
			book_id: "7",
			url: "https://citadel.example/api/v0/covers/7",
			width: 300,
			height: 450,
			cover_colors: null,
		};
		remote.fake.queryBookView.mockResolvedValue(
			bookViewResponse({ items: [book] as never[], total: 1 }),
		);
		remote.fake.listCoverThumbnails.mockResolvedValue([thumb] as never[]);
		initClient.mockResolvedValueOnce(remote.library);
		await useLibraryStore.getState().actions.initialize({
			libraryType: "calibre",
			connectionType: "remote",
			url: "https://citadel.example",
		});
		expect(remote.fake.ensureCoverThumbnails).not.toHaveBeenCalled();
		expect(useLibraryStore.getState().coverThumbs.get("7")).toEqual(thumb);
	});

	it("requests thumbnails for covers in the page inserted during initialization", async () => {
		initClient.mockReset();
		const { useLibraryStore } = await importStore();
		const remote = fakeLibrary();
		const book = {
			id: "7",
			cover_image: {
				kind: "Remote",
				local_path: null,
				url: "https://citadel.example/api/v0/books/7/cover",
			},
		};
		remote.fake.queryBookView.mockResolvedValue(
			bookViewResponse({ items: [book] as never[], total: 1 }),
		);
		initClient.mockResolvedValueOnce(remote.library);
		await useLibraryStore.getState().actions.initialize({
			libraryType: "calibre",
			connectionType: "remote",
			url: "https://citadel.example",
		});
		expect(remote.fake.ensureCoverThumbnails).toHaveBeenCalledWith(["7"]);
	});
});

describe("the page read on opening", () => {
	it("stands in while the first filter loads, so the grid never blanks", async () => {
		initClient.mockReset();
		const { useLibraryStore } = await importStore();
		const opened = fakeLibrary();
		opened.fake.queryBookView.mockResolvedValue(
			bookViewResponse({
				items: [{ id: "1" }, { id: "2" }] as never[],
				total: 2,
			}),
		);
		initClient.mockResolvedValueOnce(opened.library);
		await useLibraryStore.getState().actions.initialize(PATH_A);
		const snapshot = useLibraryStore.getState().staleBookSnapshot;
		expect(snapshot?.total).toBe(2);
		expect(snapshot?.items.map((book) => book?.id)).toEqual(["1", "2"]);
	});
});

describe("viewport book page scheduling", () => {
	it("aborts superseded viewport fetches without setting bookPagesError", async () => {
		vi.useFakeTimers();
		try {
			initClient.mockReset();
			const { useLibraryStore } = await importStore();
			const remote = fakeLibrary();

			const pendingByOffset = new Map<
				number,
				{ signal?: AbortSignal; reject: (error: unknown) => void }
			>();
			remote.fake.queryBookView.mockImplementation(async (request, options) => {
				const query = request.query;
				if (query.limit === 0 || query.offset === 0) {
					return bookViewResponse({ total: 55_000 });
				}
				return new Promise((_, reject) => {
					pendingByOffset.set(query.offset, {
						signal: options?.signal,
						reject,
					});
					options?.signal?.addEventListener("abort", () => {
						reject(new DOMException("Aborted", "AbortError"));
					});
				});
			});

			initClient.mockResolvedValueOnce(remote.library);
			await useLibraryStore.getState().actions.initialize({
				libraryType: "calibre",
				connectionType: "remote",
				url: "https://citadel.example",
			});

			const { actions } = useLibraryStore.getState();
			// Start at page 0 (already loaded), then step to page 1 (immediate).
			actions.setVisibleBookRange(0, 20);
			vi.advanceTimersByTime(150);
			actions.setVisibleBookRange(150, 170);
			const page1Flight = pendingByOffset.get(150);
			expect(page1Flight?.signal?.aborted).toBe(false);

			// Jump to the bottom: page 1 should abort immediately and not set an error.
			actions.setVisibleBookRange(54_950, 54_999);
			expect(page1Flight?.signal?.aborted).toBe(true);
			await Promise.resolve();
			await Promise.resolve();
			expect(useLibraryStore.getState().bookPagesError).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});
