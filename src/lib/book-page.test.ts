import { describe, expect, it } from "vitest";
import type {
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
import {
	afterLibrarySwitch,
	BOOK_PAGE_ROUTE_ID,
	type BookPageSearch,
	bookPageEmpty,
	bookPageEmptyCopy,
	bookPageMatch,
	bookPageSidebarItem,
	bookPageTitle,
	bookPageTokens,
	bookPageView,
	hideReadChange,
	mergedShelfFilter,
	type Place,
	parseBookPageSearch,
	placeLink,
	placePathname,
	type SubjectNames,
	sameSearch,
	shelfForPlace,
	showingPageOf,
	sortOrderChange,
	unavailablePageCopy,
	unavailablePageExit,
	withoutCustomId,
	withoutCustomIds,
	withQuery,
} from "@/lib/book-page";
import { none, some } from "@/lib/option";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";

const PREFS = { sortOrder: "nameAz" as const, hideRead: false };

const shelf = (
	id: string,
	name: string,
	filter: Partial<SmartShelfFilter> = {},
): SmartShelf => ({
	id,
	name,
	filter: { query: "", sortOrder: "nameAz", hideRead: false, ...filter },
});

const NAMES: SubjectNames = {
	authors: [
		{ id: "1", name: "Ursula K. Le Guin", sortable_name: "Le Guin, Ursula K." },
		{ id: "2", name: "Octavia Butler", sortable_name: "Butler, Octavia" },
	] as LibraryAuthor[],
	series: [{ id: 10, name: "Earthsea", book_count: 6 }] as LibrarySeries[],
	tags: [
		{ id: 1, name: "Science Fiction", book_count: 12 },
		{ id: 6, name: "Fantasy", book_count: 18 },
	] as LibraryTag[],
	publishers: [
		{ id: 4, name: "Gollancz", book_count: 9 },
	] as LibraryPublisher[],
};

const ALL_BOOKS: Place = { kind: "allBooks" };

describe("bookPageMatch & routing helpers", () => {
	it("matches All Books, valid subject routes, and shelves", () => {
		expect(bookPageMatch(BOOK_PAGE_ROUTE_ID.allBooks, {})).toEqual({
			kind: "page",
			place: ALL_BOOKS,
		});
		expect(
			bookPageMatch(BOOK_PAGE_ROUTE_ID.author, { authorId: "42" }),
		).toEqual({ kind: "page", place: { kind: "author", id: "42" } });
		expect(
			bookPageMatch(BOOK_PAGE_ROUTE_ID.series, { seriesId: "10" }),
		).toEqual({ kind: "page", place: { kind: "series", id: 10 } });
		expect(bookPageMatch(BOOK_PAGE_ROUTE_ID.tag, { tagId: "6" })).toEqual({
			kind: "page",
			place: { kind: "tag", id: 6 },
		});
		expect(
			bookPageMatch(BOOK_PAGE_ROUTE_ID.publisher, { publisherId: "4" }),
		).toEqual({ kind: "page", place: { kind: "publisher", id: 4 } });
		expect(
			bookPageMatch(BOOK_PAGE_ROUTE_ID.shelf, { shelfId: "unread" }),
		).toEqual({ kind: "page", place: { kind: "shelf", id: "unread" } });
	});

	it("rejects non-canonical, out-of-range, or non-book routes", () => {
		for (const bad of ["", "0", "007", "-1", "1.5", "abc", "2147483648"]) {
			expect(bookPageMatch(BOOK_PAGE_ROUTE_ID.tag, { tagId: bad })).toEqual({
				kind: "invalid",
				subject: "tag",
			});
		}
		expect(bookPageMatch("/authors", {})).toEqual({ kind: "none" });
		expect(bookPageMatch("/books/$bookId", { bookId: "1" })).toEqual({
			kind: "none",
		});
	});

	it("builds links, pathnames, and sidebar items", () => {
		expect(placeLink({ kind: "tag", id: 6 })).toEqual({
			to: "/tags/$tagId",
			params: { tagId: "6" },
		});
		expect(placePathname({ kind: "shelf", id: "a/b c" })).toBe(
			"/shelves/a%2Fb%20c",
		);
		expect(bookPageSidebarItem({ kind: "invalid", subject: "series" })).toEqual(
			some({ kind: "route", id: "series" }),
		);
		expect(
			bookPageSidebarItem({ kind: "page", place: { kind: "shelf", id: "s1" } }),
		).toEqual(some({ kind: "shelf", id: "s1" }));
		expect(bookPageSidebarItem({ kind: "none" })).toEqual(none());
	});
});

describe("parseBookPageSearch", () => {
	it("cleans, coerces, deduplicates, and drops invalid or unknown params", () => {
		expect(
			parseBookPageSearch({
				authors: [1, "1", "2", "bad", 0],
				series: "10",
				tags: [6, "6", -3, "1.5"],
				publishers: [],
				q: "",
				sort: "addedNewest",
				unread: true,
				author_id: 99,
				unknown: "x",
			}),
		).toEqual({
			authors: ["1", "2"],
			series: [10],
			tags: [6],
			q: "",
			sort: "addedNewest",
			unread: true,
		});
		expect(
			parseBookPageSearch({ sort: "bogus", unread: "true", q: 42 }),
		).toEqual({});
		expect(parseBookPageSearch(null)).toEqual({});
	});
});

describe("shelfForPlace & bookPageView", () => {
	const libA = shelf("s-a", "Lib A Fantasy", {
		libraryId: "lib-a",
		tagIds: [6],
		query: "dragon",
		sortOrder: "addedNewest",
		hideRead: true,
	});
	const globalShelf = shelf("s-all", "Unread", { hideRead: true });

	it("matches shelves scoped to the active library or unscoped", () => {
		expect(
			shelfForPlace({ kind: "shelf", id: "s-a" }, [libA, globalShelf], "lib-a"),
		).toEqual(some(libA));
		expect(
			shelfForPlace({ kind: "shelf", id: "s-a" }, [libA, globalShelf], "lib-b"),
		).toEqual(none());
		expect(
			shelfForPlace(
				{ kind: "shelf", id: "s-all" },
				[libA, globalShelf],
				"lib-b",
			),
		).toEqual(some(globalShelf));
	});

	it("unites built-in and custom ids without duplicating built-ins", () => {
		const view = bookPageView({
			place: { kind: "tag", id: 6 },
			search: { tags: [6, 1], authors: ["1"], q: "earth" },
			shelf: none(),
			prefs: PREFS,
		});
		expect(view.tagIds).toEqual([6, 1]);
		expect(view.authorIds).toEqual(["1"]);
		expect(view.builtIn.tagIds).toEqual([6]);
		expect(view.custom.tagIds).toEqual([1]);
		expect(view.query).toBe("earth");
		expect(view.customised).toBe(false);
	});

	it("overrides a shelf's saved base and marks it customised when search is non-empty", () => {
		const baseView = bookPageView({
			place: { kind: "shelf", id: "s-a" },
			search: {},
			shelf: some(libA),
			prefs: PREFS,
		});
		expect(baseView.query).toBe("dragon");
		expect(baseView.sortOrder).toBe("addedNewest");
		expect(baseView.hideRead).toBe(true);
		expect(baseView.customised).toBe(false);

		const edited = bookPageView({
			place: { kind: "shelf", id: "s-a" },
			search: { q: "", unread: false, tags: [1] },
			shelf: some(libA),
			prefs: PREFS,
		});
		expect(edited.query).toBe("");
		expect(edited.hideRead).toBe(false);
		expect(edited.tagIds).toEqual([6, 1]);
		expect(edited.customised).toBe(true);
	});
});

describe("search writers & sort/unread changes", () => {
	const shelfBase = {
		query: "dragon",
		sortOrder: "addedNewest" as const,
		hideRead: true,
	};

	it("omits q when it matches the page base and keeps empty q when overriding shelf text", () => {
		expect(withQuery({ tags: [1] }, "dragon", shelfBase)).toEqual({
			tags: [1],
		});
		expect(withQuery({}, "", shelfBase)).toEqual({ q: "" });
		expect(withQuery({ q: "x" }, "", { ...PREFS, query: "" })).toEqual({});
	});

	it("removes one or all custom ids while keeping q, sort, and unread", () => {
		const search: BookPageSearch = {
			authors: ["1", "2"],
			tags: [6],
			q: "hi",
			unread: true,
		};
		expect(withoutCustomId(search, { kind: "author", id: "1" })).toEqual({
			authors: ["2"],
			tags: [6],
			q: "hi",
			unread: true,
		});
		expect(withoutCustomIds(search)).toEqual({ q: "hi", unread: true });
	});

	it("writes sort/unread to search on a shelf and to preferences off a shelf", () => {
		expect(sortOrderChange({}, "nameAz", shelfBase, true)).toEqual({
			search: { sort: "nameAz" },
			preference: none(),
		});
		expect(
			sortOrderChange({ sort: "nameAz" }, "addedNewest", shelfBase, true),
		).toEqual({ search: {}, preference: none() });
		expect(
			sortOrderChange({ sort: "nameZa", q: "a" }, "authorAz", shelfBase, false),
		).toEqual({ search: { q: "a" }, preference: some("authorAz") });

		expect(hideReadChange({}, false, shelfBase, true)).toEqual({
			search: { unread: false },
			preference: none(),
		});
		expect(hideReadChange({ unread: false }, true, shelfBase, true)).toEqual({
			search: {},
			preference: none(),
		});
		expect(hideReadChange({ unread: true }, false, shelfBase, false)).toEqual({
			search: {},
			preference: some(false),
		});
	});

	it("compares searches semantically via sameSearch", () => {
		expect(sameSearch({ tags: [1, 1] }, { tags: [1] })).toBe(true);
		expect(sameSearch({ q: "" }, {})).toBe(false);
	});
});

describe("bookPageTokens & bookPageTitle", () => {
	it("omits a subject page's own subject from tokens and marks built-in vs removable", () => {
		const tagPage = bookPageView({
			place: { kind: "tag", id: 6 },
			search: { tags: [1], authors: ["1"] },
			shelf: none(),
			prefs: PREFS,
		});
		expect(
			bookPageTokens({ kind: "tag", id: 6 }, tagPage, NAMES).map((t) => ({
				key: t.key,
				label: t.label,
				removable: t.removable,
			})),
		).toEqual([
			{ key: "author:1", label: "Author: Ursula K. Le Guin", removable: true },
			{ key: "tag:1", label: "Tag: Science Fiction", removable: true },
		]);

		const myShelf = shelf("s1", "Fantasy", { tagIds: [6] });
		const shelfView = bookPageView({
			place: { kind: "shelf", id: "s1" },
			search: { tags: [1] },
			shelf: some(myShelf),
			prefs: PREFS,
		});
		expect(
			bookPageTokens({ kind: "shelf", id: "s1" }, shelfView, NAMES).map((t) => [
				t.key,
				t.removable,
			]),
		).toEqual([
			["tag:6", false],
			["tag:1", true],
		]);
	});

	it("falls back to the subject kind label while names are pending", () => {
		const pending: SubjectNames = {
			authors: null,
			series: null,
			tags: null,
			publishers: null,
		};
		const view = bookPageView({
			place: ALL_BOOKS,
			search: { tags: [6] },
			shelf: none(),
			prefs: PREFS,
		});
		expect(bookPageTokens(ALL_BOOKS, view, pending)[0]?.label).toBe("Tag");
		expect(bookPageTitle({ kind: "tag", id: 6 }, pending, none())).toEqual({
			kind: "pending",
		});
		expect(bookPageTitle({ kind: "tag", id: 999 }, NAMES, none())).toEqual({
			kind: "missing",
		});
		expect(bookPageTitle({ kind: "tag", id: 6 }, NAMES, none())).toEqual({
			kind: "named",
			name: "Fantasy",
		});
	});
});

describe("mergedShelfFilter", () => {
	it("merges ids/overrides, preserves unknown saved fields, and keeps libraryId", () => {
		const saved = {
			query: "old",
			sortOrder: "nameAz" as const,
			hideRead: false,
			tagIds: [6],
			libraryId: "lib-a",
			futureField: "keep-me",
		} as SmartShelfFilter;
		expect(
			mergedShelfFilter(
				saved,
				{ tags: [1], q: "new", unread: true },
				undefined,
			),
		).toEqual({
			query: "new",
			sortOrder: "nameAz",
			hideRead: true,
			tagIds: [6, 1],
			libraryId: "lib-a",
			futureField: "keep-me",
		});
	});
});

describe("afterLibrarySwitch, empty states & showingPageOf", () => {
	it("routes subjects to their list, library-scoped shelves to All Books, and drops custom ids", () => {
		expect(
			afterLibrarySwitch({ kind: "author", id: "1" }, undefined, {}),
		).toEqual({
			kind: "subjectList",
			subject: "author",
		});
		expect(
			afterLibrarySwitch(
				{ kind: "shelf", id: "s1" },
				shelf("s1", "Scoped", { libraryId: "lib-a" }),
				{},
			),
		).toEqual({ kind: "allBooks" });
		expect(
			afterLibrarySwitch(ALL_BOOKS, undefined, { tags: [6], q: "dune" }),
		).toEqual({ kind: "search", search: { q: "dune" } });
		expect(afterLibrarySwitch(ALL_BOOKS, undefined, { q: "dune" })).toEqual({
			kind: "stay",
		});
	});

	it("prioritises search > custom filters > unreadOnly > place for empty copy", () => {
		const emptySearch = bookPageEmpty({
			query: "  dune ",
			hideRead: true,
			custom: { authorIds: ["1"], seriesIds: [], tagIds: [], publisherIds: [] },
		});
		expect(emptySearch).toEqual({ kind: "search", text: "dune" });
		expect(bookPageEmptyCopy({ kind: "tag", id: 6 }, emptySearch).title).toBe(
			"No books here match “dune”",
		);
		expect(
			bookPageEmpty({
				query: "",
				hideRead: true,
				custom: { authorIds: [], seriesIds: [], tagIds: [], publisherIds: [] },
			}),
		).toEqual({ kind: "unreadOnly" });
	});

	it("reads showingPageOf and unavailable page exits", () => {
		expect(
			showingPageOf({
				routeId: "/tags/$tagId",
				params: { tagId: "6" },
				search: { q: "abc", bogus: 1 },
			}),
		).toEqual({
			bookPage: { kind: "page", place: { kind: "tag", id: 6 } },
			search: { q: "abc" },
		});
		expect(showingPageOf(undefined)).toEqual({
			bookPage: { kind: "none" },
			search: {},
		});
		expect(unavailablePageCopy("shelf").action).toBe("Show all books");
		expect(unavailablePageExit("shelf")).toEqual({ to: "/" });
		expect(unavailablePageExit("tag")).toEqual({ to: "/tags" });
	});
});
