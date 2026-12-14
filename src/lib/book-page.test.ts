import { describe, expect, it } from "vitest";
import { none, type Option, some } from "@/lib/option";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { type SubjectIdLists, shelfFilterOf } from "@/lib/shelves";
import {
	afterLibrarySwitch,
	BOOK_PAGE_ROUTE_ID,
	type BookPageBase,
	type BookPagePrefs,
	type BookPageSearch,
	bookPageBase,
	bookPageEmpty,
	bookPageEmptyCopy,
	bookPageMatch,
	bookPageSidebarItem,
	bookPageTitle,
	bookPageTokens,
	bookPageView,
	hasSubjectIds,
	hideReadChange,
	mergedShelfFilter,
	type Place,
	parseBookPageSearch,
	placeLink,
	placePathname,
	placeSidebarItem,
	type SubjectNames,
	sameSearch,
	shelfForPlace,
	showingPageOf,
	showsShelf,
	sortOrderChange,
	subjectListLink,
	unavailablePageCopy,
	unavailablePageExit,
	withCustomId,
	withHideRead,
	withoutCustomId,
	withoutCustomIds,
	withoutHideRead,
	withoutSortOrder,
	withQuery,
	withSortOrder,
} from "./book-page";

const ALL_BOOKS: Place = { kind: "allBooks" };
const AUTHOR: Place = { kind: "author", id: "12" };
const SERIES: Place = { kind: "series", id: 4 };
const TAG: Place = { kind: "tag", id: 7 };
const PUBLISHER: Place = { kind: "publisher", id: 3 };
const SHELF: Place = { kind: "shelf", id: "shelf-1" };

const NO_IDS: SubjectIdLists = {
	authorIds: [],
	seriesIds: [],
	tagIds: [],
	publisherIds: [],
};

const PREFS: BookPagePrefs = { sortOrder: "authorAz", hideRead: false };

const baseFilter: SmartShelfFilter = {
	query: "",
	sortOrder: "nameAz",
	hideRead: true,
};

const shelfOf = (filter: Partial<SmartShelfFilter> = {}): SmartShelf => ({
	id: "shelf-1",
	name: "Dragons",
	filter: { ...baseFilter, ...filter },
});

const noShelf: Option<SmartShelf> = none();

const hasNoUndefinedValues = (search: BookPageSearch): boolean =>
	Object.values(search).every((value) => value !== undefined);

describe("bookPageMatch", () => {
	it("reads All Books", () => {
		expect(bookPageMatch("/", {})).toEqual({ kind: "page", place: ALL_BOOKS });
	});

	it("reads each subject page's place from its param", () => {
		expect(bookPageMatch("/authors/$authorId", { authorId: "12" })).toEqual({
			kind: "page",
			place: AUTHOR,
		});
		expect(bookPageMatch("/series/$seriesId", { seriesId: "4" })).toEqual({
			kind: "page",
			place: SERIES,
		});
		expect(bookPageMatch("/tags/$tagId", { tagId: "7" })).toEqual({
			kind: "page",
			place: TAG,
		});
		expect(
			bookPageMatch("/publishers/$publisherId", { publisherId: "3" }),
		).toEqual({ kind: "page", place: PUBLISHER });
	});

	it("keeps an author's id a string and makes the others integers", () => {
		const author = bookPageMatch(BOOK_PAGE_ROUTE_ID.author, { authorId: "5" });
		const tag = bookPageMatch(BOOK_PAGE_ROUTE_ID.tag, { tagId: "5" });
		expect(author).toEqual({
			kind: "page",
			place: { kind: "author", id: "5" },
		});
		expect(tag).toEqual({ kind: "page", place: { kind: "tag", id: 5 } });
	});

	it("reads a shelf page, whatever its id", () => {
		expect(bookPageMatch("/shelves/$shelfId", { shelfId: "shelf-1" })).toEqual({
			kind: "page",
			place: SHELF,
		});
		expect(
			bookPageMatch("/shelves/$shelfId", { shelfId: "builtin-unread" }),
		).toEqual({ kind: "page", place: { kind: "shelf", id: "builtin-unread" } });
		expect(bookPageMatch("/shelves/$shelfId", {})).toEqual({
			kind: "page",
			place: { kind: "shelf", id: "" },
		});
	});

	it.each([
		"/authors/",
		"/authors",
		"/series/",
		"/tags/",
		"/publishers/",
		"/settings",
		"/books/$bookId",
		"__root__",
		"",
	])("is not a book page on %s", (routeId) => {
		expect(bookPageMatch(routeId, { authorId: "12", bookId: "3" })).toEqual({
			kind: "none",
		});
	});

	it.each([
		"abc",
		"",
		"1.5",
		"-3",
		"0",
		"007",
		"+7",
		" 7",
		"7 ",
		"1e3",
		"0x10",
		"2147483648",
		"99999999999999999999",
		"author_12",
	])("finds no id in the segment %j", (segment) => {
		expect(bookPageMatch("/series/$seriesId", { seriesId: segment })).toEqual({
			kind: "invalid",
			subject: "series",
		});
		expect(bookPageMatch("/authors/$authorId", { authorId: segment })).toEqual({
			kind: "invalid",
			subject: "author",
		});
	});

	it("names the subject kind of every page with a bad id", () => {
		expect(bookPageMatch("/tags/$tagId", { tagId: "1.5" })).toEqual({
			kind: "invalid",
			subject: "tag",
		});
		expect(
			bookPageMatch("/publishers/$publisherId", { publisherId: "x" }),
		).toEqual({ kind: "invalid", subject: "publisher" });
	});

	it("finds no id when the param is missing, misnamed or not a string", () => {
		expect(bookPageMatch("/series/$seriesId", {})).toEqual({
			kind: "invalid",
			subject: "series",
		});
		expect(bookPageMatch("/series/$seriesId", { tagId: "4" })).toEqual({
			kind: "invalid",
			subject: "series",
		});
		expect(bookPageMatch("/series/$seriesId", { seriesId: 4 })).toEqual({
			kind: "invalid",
			subject: "series",
		});
	});

	it("accepts the largest id the backend can read", () => {
		expect(bookPageMatch("/tags/$tagId", { tagId: "2147483647" })).toEqual({
			kind: "page",
			place: { kind: "tag", id: 2147483647 },
		});
	});
});

describe("placeLink", () => {
	it("links each place to its route, with string params", () => {
		expect(placeLink(ALL_BOOKS)).toEqual({ to: "/" });
		expect(placeLink(AUTHOR)).toEqual({
			to: "/authors/$authorId",
			params: { authorId: "12" },
		});
		expect(placeLink(SERIES)).toEqual({
			to: "/series/$seriesId",
			params: { seriesId: "4" },
		});
		expect(placeLink(TAG)).toEqual({
			to: "/tags/$tagId",
			params: { tagId: "7" },
		});
		expect(placeLink(PUBLISHER)).toEqual({
			to: "/publishers/$publisherId",
			params: { publisherId: "3" },
		});
		expect(placeLink(SHELF)).toEqual({
			to: "/shelves/$shelfId",
			params: { shelfId: "shelf-1" },
		});
	});

	it("leads back to the same place through the router's match", () => {
		for (const place of [ALL_BOOKS, AUTHOR, SERIES, TAG, PUBLISHER, SHELF]) {
			const link = placeLink(place);
			expect(
				bookPageMatch(link.to, "params" in link ? link.params : {}),
			).toEqual({ kind: "page", place });
		}
	});
});

describe("placePathname", () => {
	it("gives each place's own path", () => {
		expect(placePathname(ALL_BOOKS)).toBe("/");
		expect(placePathname(AUTHOR)).toBe("/authors/12");
		expect(placePathname(SERIES)).toBe("/series/4");
		expect(placePathname(TAG)).toBe("/tags/7");
		expect(placePathname(PUBLISHER)).toBe("/publishers/3");
		expect(placePathname(SHELF)).toBe("/shelves/shelf-1");
	});

	it("leaves the ids shelves have as they are", () => {
		const id = "3f2b8c1e-9d4a-4f6b-8a7c-1e2d3c4b5a69";
		expect(placePathname({ kind: "shelf", id })).toBe(`/shelves/${id}`);
		expect(placePathname({ kind: "shelf", id: "builtin-unread" })).toBe(
			"/shelves/builtin-unread",
		);
	});

	it("escapes an id that could not sit in a path", () => {
		expect(placePathname({ kind: "shelf", id: "a/b c" })).toBe(
			"/shelves/a%2Fb%20c",
		);
	});
});

describe("sidebar", () => {
	it("lights All Books on All Books", () => {
		expect(placeSidebarItem(ALL_BOOKS)).toEqual({
			kind: "route",
			id: "allBooks",
		});
	});

	it("lights a subject's list item on its page", () => {
		expect(placeSidebarItem(AUTHOR)).toEqual({ kind: "route", id: "authors" });
		expect(placeSidebarItem(SERIES)).toEqual({ kind: "route", id: "series" });
		expect(placeSidebarItem(TAG)).toEqual({ kind: "route", id: "tags" });
		expect(placeSidebarItem(PUBLISHER)).toEqual({
			kind: "route",
			id: "publishers",
		});
	});

	it("lights the shelf on a shelf's page", () => {
		expect(placeSidebarItem(SHELF)).toEqual({ kind: "shelf", id: "shelf-1" });
	});

	it("reads the lit item straight from the router's match", () => {
		expect(
			bookPageSidebarItem(bookPageMatch("/tags/$tagId", { tagId: "7" })),
		).toEqual(some({ kind: "route", id: "tags" }));
		expect(
			bookPageSidebarItem(
				bookPageMatch("/shelves/$shelfId", { shelfId: "shelf-1" }),
			),
		).toEqual(some({ kind: "shelf", id: "shelf-1" }));
	});

	it("still lights the list item when the subject's id is bad", () => {
		expect(
			bookPageSidebarItem(bookPageMatch("/tags/$tagId", { tagId: "abc" })),
		).toEqual(some({ kind: "route", id: "tags" }));
	});

	it("lights nothing of its own off the book pages", () => {
		expect(bookPageSidebarItem(bookPageMatch("/settings", {}))).toEqual(none());
		expect(bookPageSidebarItem(bookPageMatch("/authors/", {}))).toEqual(none());
	});

	it("names the list page each subject sits under", () => {
		expect(subjectListLink("author")).toEqual({ to: "/authors" });
		expect(subjectListLink("series")).toEqual({ to: "/series" });
		expect(subjectListLink("tag")).toEqual({ to: "/tags" });
		expect(subjectListLink("publisher")).toEqual({ to: "/publishers" });
	});
});

describe("parseBookPageSearch", () => {
	it("reads nothing out of nothing", () => {
		expect(parseBookPageSearch({})).toEqual({});
		expect(parseBookPageSearch(undefined)).toEqual({});
		expect(parseBookPageSearch(null)).toEqual({});
		expect(parseBookPageSearch("authors")).toEqual({});
		expect(parseBookPageSearch(7)).toEqual({});
		expect(parseBookPageSearch([1, 2])).toEqual({});
	});

	it("reads a full search as it is", () => {
		const search: BookPageSearch = {
			authors: ["12", "13"],
			series: [4],
			tags: [3, 4],
			publishers: [9],
			q: "dragon",
			sort: "addedNewest",
			unread: true,
		};
		expect(parseBookPageSearch(search)).toEqual(search);
	});

	it("drops unknown keys", () => {
		expect(
			parseBookPageSearch({ q: "x", page: 2, scope: "tags", notTags: [1] }),
		).toEqual({ q: "x" });
	});

	it("drops the keys of links from before subject pages", () => {
		expect(
			parseBookPageSearch({
				author_id: "12",
				series_id: 4,
				tag_id: 7,
				publisher_id: 3,
			}),
		).toEqual({});
		expect(
			parseBookPageSearch({ author_id: 12, tag_id: "7", tags: [3], q: "x" }),
		).toEqual({ tags: [3], q: "x" });
	});

	it("drops empty lists", () => {
		expect(
			parseBookPageSearch({
				authors: [],
				series: [],
				tags: [],
				publishers: [],
			}),
		).toEqual({});
	});

	it("turns numeric author ids into strings", () => {
		expect(parseBookPageSearch({ authors: [12, "13"] })).toEqual({
			authors: ["12", "13"],
		});
	});

	it("accepts numeric strings in the integer lists", () => {
		expect(
			parseBookPageSearch({ series: ["4"], tags: ["3", 4], publishers: ["9"] }),
		).toEqual({ series: [4], tags: [3, 4], publishers: [9] });
	});

	it("removes duplicates, keeping the first of each in place", () => {
		expect(
			parseBookPageSearch({
				authors: ["12", 12, "13", "12"],
				tags: [4, 3, "4", 3],
			}),
		).toEqual({ authors: ["12", "13"], tags: [4, 3] });
	});

	it("drops entries that are not ids and keeps the rest", () => {
		expect(
			parseBookPageSearch({
				authors: ["abc", "", "12", null, 1.5, "007", {}, ["13"], -2, 0],
				tags: [3, "x", 1.5, -1, 0, null, undefined, true, "2147483648", 4],
			}),
		).toEqual({ authors: ["12"], tags: [3, 4] });
	});

	it("drops a list left empty by its invalid entries", () => {
		expect(parseBookPageSearch({ series: ["abc", 1.5], tags: [null] })).toEqual(
			{},
		);
	});

	it("reads a bare value as a list of one", () => {
		expect(parseBookPageSearch({ authors: 12, tags: 3, series: "4" })).toEqual({
			authors: ["12"],
			series: [4],
			tags: [3],
		});
		expect(parseBookPageSearch({ tags: "abc", publishers: {} })).toEqual({});
	});

	it("keeps only a valid sort order", () => {
		expect(parseBookPageSearch({ sort: "nameZa" })).toEqual({ sort: "nameZa" });
		expect(parseBookPageSearch({ sort: "name-desc" })).toEqual({});
		expect(parseBookPageSearch({ sort: "toString" })).toEqual({});
		expect(parseBookPageSearch({ sort: 1 })).toEqual({});
		expect(parseBookPageSearch({ sort: ["nameZa"] })).toEqual({});
	});

	it("keeps only a boolean unread", () => {
		expect(parseBookPageSearch({ unread: true })).toEqual({ unread: true });
		expect(parseBookPageSearch({ unread: false })).toEqual({ unread: false });
		expect(parseBookPageSearch({ unread: "true" })).toEqual({});
		expect(parseBookPageSearch({ unread: 1 })).toEqual({});
		expect(parseBookPageSearch({ unread: null })).toEqual({});
	});

	it("keeps only a string q, even an empty one", () => {
		expect(parseBookPageSearch({ q: "dragon" })).toEqual({ q: "dragon" });
		expect(parseBookPageSearch({ q: "" })).toEqual({ q: "" });
		expect(parseBookPageSearch({ q: "  two words " })).toEqual({
			q: "  two words ",
		});
		expect(parseBookPageSearch({ q: 1984 })).toEqual({});
		expect(parseBookPageSearch({ q: null })).toEqual({});
		expect(parseBookPageSearch({ q: ["dragon"] })).toEqual({});
	});

	it("leaves no key with an undefined value", () => {
		const messy = {
			authors: undefined,
			series: [],
			tags: ["x"],
			publishers: null,
			q: undefined,
			sort: undefined,
			unread: undefined,
			other: undefined,
		};
		expect(Object.keys(parseBookPageSearch(messy))).toEqual([]);
		expect(
			Object.keys(parseBookPageSearch({ ...messy, tags: [3], q: "" })),
		).toEqual(["tags", "q"]);
	});

	it("parses its own result to the same thing", () => {
		const once = parseBookPageSearch({
			authors: [12, "12", "x"],
			tags: ["3", 4, 4],
			q: "",
			sort: "authorZa",
			unread: false,
			junk: 1,
		});
		expect(parseBookPageSearch(once)).toEqual(once);
	});

	it("does not change the object it reads", () => {
		const raw = { tags: [3, 3, "x"], q: "x" };
		parseBookPageSearch(raw);
		expect(raw).toEqual({ tags: [3, 3, "x"], q: "x" });
	});
});

describe("shelfForPlace", () => {
	const global = shelfOf();
	const scoped: SmartShelf = {
		id: "shelf-2",
		name: "Tagged",
		filter: { ...baseFilter, tagIds: [7], libraryId: "lib-a" },
	};
	const shelves = [global, scoped];

	it("finds the shelf a place names", () => {
		expect(shelfForPlace(SHELF, shelves, "lib-a")).toEqual(some(global));
		expect(
			shelfForPlace({ kind: "shelf", id: "shelf-2" }, shelves, "lib-a"),
		).toEqual(some(scoped));
	});

	it("finds a global shelf in any library, or with none known", () => {
		expect(shelfForPlace(SHELF, shelves, "lib-b")).toEqual(some(global));
		expect(shelfForPlace(SHELF, shelves, undefined)).toEqual(some(global));
	});

	it("finds no shelf under an unknown id", () => {
		expect(
			shelfForPlace({ kind: "shelf", id: "gone" }, shelves, "lib-a"),
		).toEqual(none());
		expect(shelfForPlace({ kind: "shelf", id: "" }, shelves, "lib-a")).toEqual(
			none(),
		);
	});

	it("finds no shelf scoped to another library", () => {
		const place: Place = { kind: "shelf", id: "shelf-2" };
		expect(shelfForPlace(place, shelves, "lib-b")).toEqual(none());
		expect(shelfForPlace(place, shelves, undefined)).toEqual(none());
	});

	it("finds no shelf for a place that is not one", () => {
		expect(shelfForPlace(ALL_BOOKS, shelves, "lib-a")).toEqual(none());
		expect(
			shelfForPlace({ kind: "author", id: "shelf-1" }, shelves, "lib-a"),
		).toEqual(none());
	});
});

describe("bookPageBase", () => {
	it("is the preferences and no text off a shelf", () => {
		const prefs: BookPagePrefs = { sortOrder: "addedOldest", hideRead: true };
		const expected = { query: "", sortOrder: "addedOldest", hideRead: true };
		expect(bookPageBase(ALL_BOOKS, noShelf, prefs)).toEqual(expected);
		expect(bookPageBase(TAG, noShelf, prefs)).toEqual(expected);
	});

	it("is the shelf's saved values on its page", () => {
		const shelf = shelfOf({ query: "dragon", sortOrder: "nameZa" });
		expect(bookPageBase(SHELF, some(shelf), PREFS)).toEqual({
			query: "dragon",
			sortOrder: "nameZa",
			hideRead: true,
		});
	});

	it("falls back to the preferences when the shelf is missing", () => {
		expect(bookPageBase(SHELF, noShelf, PREFS)).toEqual({
			query: "",
			sortOrder: "authorAz",
			hideRead: false,
		});
	});

	it("ignores a shelf handed to a page that is not a shelf's", () => {
		expect(
			bookPageBase(AUTHOR, some(shelfOf({ query: "dragon" })), PREFS),
		).toEqual({ query: "", sortOrder: "authorAz", hideRead: false });
	});
});

describe("bookPageView", () => {
	it("shows All Books by the preferences, with no ids", () => {
		expect(
			bookPageView({
				place: ALL_BOOKS,
				search: {},
				shelf: noShelf,
				prefs: { sortOrder: "addedNewest", hideRead: true },
			}),
		).toEqual({
			query: "",
			sortOrder: "addedNewest",
			hideRead: true,
			...NO_IDS,
			base: { query: "", sortOrder: "addedNewest", hideRead: true },
			builtIn: NO_IDS,
			custom: NO_IDS,
			customised: false,
		});
	});

	it("lets the search override text, sort and unread-only", () => {
		const view = bookPageView({
			place: ALL_BOOKS,
			search: { q: "dune", sort: "nameZa", unread: true },
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(view).toMatchObject({
			query: "dune",
			sortOrder: "nameZa",
			hideRead: true,
			base: { query: "", sortOrder: "authorAz", hideRead: false },
		});
	});

	it("lets unread=false override an unread-only preference", () => {
		const view = bookPageView({
			place: TAG,
			search: { unread: false },
			shelf: noShelf,
			prefs: { sortOrder: "authorAz", hideRead: true },
		});
		expect(view.hideRead).toBe(false);
	});

	it("builds a subject page's own subject in", () => {
		const author = bookPageView({
			place: AUTHOR,
			search: {},
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(author.builtIn).toEqual({ ...NO_IDS, authorIds: ["12"] });
		expect(author.custom).toEqual(NO_IDS);
		expect(author.authorIds).toEqual(["12"]);

		const each = [SERIES, TAG, PUBLISHER].map((place) =>
			bookPageView({ place, search: {}, shelf: noShelf, prefs: PREFS }),
		);
		expect(each.map((view) => view.seriesIds)).toEqual([[4], [], []]);
		expect(each.map((view) => view.tagIds)).toEqual([[], [7], []]);
		expect(each.map((view) => view.publisherIds)).toEqual([[], [], [3]]);
	});

	it("unites the subject with the search's lists, the subject first", () => {
		const view = bookPageView({
			place: TAG,
			search: { tags: [3, 4], authors: ["12"], publishers: [9] },
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(view.builtIn).toEqual({ ...NO_IDS, tagIds: [7] });
		expect(view.custom).toEqual({
			authorIds: ["12"],
			seriesIds: [],
			tagIds: [3, 4],
			publisherIds: [9],
		});
		expect(view).toMatchObject({
			authorIds: ["12"],
			seriesIds: [],
			tagIds: [7, 3, 4],
			publisherIds: [9],
		});
	});

	it("does not list a custom id that repeats the subject", () => {
		const view = bookPageView({
			place: TAG,
			search: { tags: [3, 7] },
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(view.custom.tagIds).toEqual([3]);
		expect(view.tagIds).toEqual([7, 3]);
	});

	it("tells an author id from the same number as a tag id", () => {
		const view = bookPageView({
			place: { kind: "author", id: "7" },
			search: { tags: [7], authors: ["7"] },
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(view.custom).toEqual({ ...NO_IDS, tagIds: [7] });
		expect(view.authorIds).toEqual(["7"]);
	});

	it("never calls a page that is not a shelf's customised", () => {
		for (const place of [ALL_BOOKS, AUTHOR, SERIES, TAG, PUBLISHER]) {
			const view = bookPageView({
				place,
				search: { q: "x", tags: [3], sort: "nameZa", unread: true },
				shelf: noShelf,
				prefs: PREFS,
			});
			expect(view.customised).toBe(false);
		}
	});

	describe("on a shelf's page", () => {
		const shelf = shelfOf({
			query: "dragon",
			sortOrder: "nameZa",
			hideRead: true,
			authorIds: ["12"],
			tagIds: [7, 8],
			libraryId: "lib-a",
		});

		it("shows the shelf as saved, whatever the preferences are", () => {
			const lists = {
				authorIds: ["12"],
				seriesIds: [],
				tagIds: [7, 8],
				publisherIds: [],
			};
			expect(
				bookPageView({
					place: SHELF,
					search: {},
					shelf: some(shelf),
					prefs: { sortOrder: "addedOldest", hideRead: false },
				}),
			).toEqual({
				query: "dragon",
				sortOrder: "nameZa",
				hideRead: true,
				...lists,
				base: { query: "dragon", sortOrder: "nameZa", hideRead: true },
				builtIn: lists,
				custom: NO_IDS,
				customised: false,
			});
		});

		it("lets the search override the shelf's saved values", () => {
			const view = bookPageView({
				place: SHELF,
				search: { q: "wyvern", sort: "addedNewest", unread: false },
				shelf: some(shelf),
				prefs: PREFS,
			});
			expect(view).toMatchObject({
				query: "wyvern",
				sortOrder: "addedNewest",
				hideRead: false,
				customised: true,
			});
		});

		it("shows no text when q is empty over a shelf saved with text", () => {
			const view = bookPageView({
				place: SHELF,
				search: { q: "" },
				shelf: some(shelf),
				prefs: PREFS,
			});
			expect(view.query).toBe("");
			expect(view.base.query).toBe("dragon");
			expect(view.customised).toBe(true);
		});

		it("unites the shelf's lists with the search's, the shelf's first", () => {
			const view = bookPageView({
				place: SHELF,
				search: { tags: [3], authors: ["13"], series: [4] },
				shelf: some(shelf),
				prefs: PREFS,
			});
			expect(view.custom).toEqual({
				authorIds: ["13"],
				seriesIds: [4],
				tagIds: [3],
				publisherIds: [],
			});
			expect(view).toMatchObject({
				authorIds: ["12", "13"],
				seriesIds: [4],
				tagIds: [7, 8, 3],
				publisherIds: [],
				customised: true,
			});
		});

		it("does not list a custom id the shelf already has", () => {
			const view = bookPageView({
				place: SHELF,
				search: { tags: [8, 3], authors: ["12"] },
				shelf: some(shelf),
				prefs: PREFS,
			});
			expect(view.custom).toEqual({ ...NO_IDS, tagIds: [3] });
			expect(view.tagIds).toEqual([7, 8, 3]);
			expect(view.authorIds).toEqual(["12"]);
		});

		it("is customised by any param, even one that changes nothing", () => {
			const views = [
				{ unread: true },
				{ sort: "nameZa" as const },
				{ q: "dragon" },
				{ tags: [7] },
			].map((search) =>
				bookPageView({
					place: SHELF,
					search,
					shelf: some(shelf),
					prefs: PREFS,
				}),
			);
			expect(views.map((view) => view.customised)).toEqual([
				true,
				true,
				true,
				true,
			]);
		});

		it("is not customised by params that are not the page's", () => {
			const view = bookPageView({
				place: SHELF,
				search: { tags: [], junk: 1, tag_id: 3 } as BookPageSearch,
				shelf: some(shelf),
				prefs: PREFS,
			});
			expect(view.customised).toBe(false);
		});

		it("folds in the single ids of a shelf saved before lists", () => {
			const legacy = shelfOf({ authorId: "12", seriesId: 4, tagId: 7 });
			const view = bookPageView({
				place: SHELF,
				search: { tags: [7, 3] },
				shelf: some(legacy),
				prefs: PREFS,
			});
			expect(view.builtIn).toEqual({
				authorIds: ["12"],
				seriesIds: [4],
				tagIds: [7],
				publisherIds: [],
			});
			expect(view.custom).toEqual({ ...NO_IDS, tagIds: [3] });
			expect(view.tagIds).toEqual([7, 3]);
		});

		it("shows a missing shelf by the preferences, never customised", () => {
			const view = bookPageView({
				place: SHELF,
				search: { q: "x", tags: [3] },
				shelf: noShelf,
				prefs: PREFS,
			});
			expect(view).toMatchObject({
				query: "x",
				sortOrder: "authorAz",
				hideRead: false,
				builtIn: NO_IDS,
				tagIds: [3],
				customised: false,
			});
		});
	});

	it("ignores a shelf handed to a page that is not a shelf's", () => {
		const view = bookPageView({
			place: ALL_BOOKS,
			search: {},
			shelf: some(shelfOf({ query: "dragon", tagIds: [7] })),
			prefs: PREFS,
		});
		expect(view.query).toBe("");
		expect(view.sortOrder).toBe("authorAz");
		expect(view.tagIds).toEqual([]);
		expect(view.customised).toBe(false);

		const searched = bookPageView({
			place: TAG,
			search: { q: "x", tags: [3] },
			shelf: some(shelfOf({ tagIds: [8] })),
			prefs: PREFS,
		});
		expect(searched.tagIds).toEqual([7, 3]);
		expect(searched.customised).toBe(false);
	});

	it("cleans a search that was not parsed first", () => {
		const view = bookPageView({
			place: ALL_BOOKS,
			search: { tags: [3, 3, "x"], sort: "bogus" } as unknown as BookPageSearch,
			shelf: noShelf,
			prefs: PREFS,
		});
		expect(view.tagIds).toEqual([3]);
		expect(view.sortOrder).toBe("authorAz");
	});
});

describe("search writers", () => {
	const plain: BookPageBase = {
		query: "",
		sortOrder: "authorAz",
		hideRead: false,
	};
	const saved: BookPageBase = {
		query: "dragon",
		sortOrder: "nameZa",
		hideRead: true,
	};
	const full: BookPageSearch = {
		authors: ["12"],
		series: [4],
		tags: [3, 4],
		publishers: [9],
		q: "dune",
		sort: "addedNewest",
		unread: true,
	};

	describe("withQuery", () => {
		it("writes the text", () => {
			expect(withQuery({}, "dune", plain)).toEqual({ q: "dune" });
			expect(withQuery({ q: "du" }, "dune", plain)).toEqual({ q: "dune" });
		});

		it("removes q when the text is the base's", () => {
			expect(withQuery({ q: "dune" }, "", plain)).toEqual({});
			expect(withQuery({ q: "wyvern" }, "dragon", saved)).toEqual({});
			expect(withQuery({}, "", plain)).toEqual({});
		});

		it("writes an empty q over a shelf saved with text", () => {
			expect(withQuery({}, "", saved)).toEqual({ q: "" });
			expect(Object.keys(withQuery({}, "", saved))).toEqual(["q"]);
		});

		it("keeps the text exactly as typed", () => {
			expect(withQuery({}, " dune ", plain)).toEqual({ q: " dune " });
			expect(withQuery({}, "dragon ", saved)).toEqual({ q: "dragon " });
			expect(withQuery({}, "1984", plain)).toEqual({ q: "1984" });
		});

		it("leaves the other params alone", () => {
			const { q: _q, ...rest } = full;
			expect(withQuery(full, "arrakis", plain)).toEqual({
				...rest,
				q: "arrakis",
			});
			expect(withQuery(full, "", plain)).toEqual(rest);
		});
	});

	describe("withSortOrder and withoutSortOrder", () => {
		it("writes a sort that differs from the base's", () => {
			expect(withSortOrder({}, "addedNewest", saved)).toEqual({
				sort: "addedNewest",
			});
			expect(withSortOrder({ sort: "nameAz" }, "addedNewest", saved)).toEqual({
				sort: "addedNewest",
			});
		});

		it("removes sort when it is the base's", () => {
			expect(withSortOrder({ sort: "addedNewest" }, "nameZa", saved)).toEqual(
				{},
			);
			expect(withSortOrder({}, "authorAz", plain)).toEqual({});
		});

		it("removes the override, keeping the rest", () => {
			const { sort: _sort, ...rest } = full;
			expect(withoutSortOrder(full)).toEqual(rest);
			expect(withoutSortOrder({})).toEqual({});
			expect(Object.keys(withoutSortOrder({ sort: "nameAz" }))).toEqual([]);
		});
	});

	describe("withHideRead and withoutHideRead", () => {
		it("writes an unread-only that differs from the base's", () => {
			expect(withHideRead({}, false, saved)).toEqual({ unread: false });
			expect(withHideRead({}, true, plain)).toEqual({ unread: true });
		});

		it("removes unread when it is the base's", () => {
			expect(withHideRead({ unread: false }, true, saved)).toEqual({});
			expect(withHideRead({ unread: true }, false, plain)).toEqual({});
		});

		it("removes the override, keeping the rest", () => {
			const { unread: _unread, ...rest } = full;
			expect(withoutHideRead(full)).toEqual(rest);
			expect(Object.keys(withoutHideRead({ unread: false }))).toEqual([]);
		});
	});

	describe("withCustomId", () => {
		it("adds an id of each kind, last in its list", () => {
			expect(withCustomId({}, { kind: "author", id: "12" }, NO_IDS)).toEqual({
				authors: ["12"],
			});
			expect(
				withCustomId({ series: [4] }, { kind: "series", id: 5 }, NO_IDS),
			).toEqual({ series: [4, 5] });
			expect(
				withCustomId({ tags: [4, 3] }, { kind: "tag", id: 9 }, NO_IDS),
			).toEqual({ tags: [4, 3, 9] });
			expect(
				withCustomId({ q: "x" }, { kind: "publisher", id: 9 }, NO_IDS),
			).toEqual({ publishers: [9], q: "x" });
		});

		it("does not add an id the search already has", () => {
			expect(
				withCustomId({ tags: [3, 4] }, { kind: "tag", id: 3 }, NO_IDS),
			).toEqual({ tags: [3, 4] });
		});

		it("does not add an id the page has built in", () => {
			const builtIn = { ...NO_IDS, tagIds: [7], authorIds: ["12"] };
			expect(withCustomId({}, { kind: "tag", id: 7 }, builtIn)).toEqual({});
			expect(
				withCustomId({ q: "x" }, { kind: "author", id: "12" }, builtIn),
			).toEqual({ q: "x" });
			expect(withCustomId({}, { kind: "series", id: 7 }, builtIn)).toEqual({
				series: [7],
			});
		});
	});

	describe("withoutCustomId", () => {
		it("removes just that id", () => {
			expect(withoutCustomId(full, { kind: "tag", id: 3 })).toEqual({
				...full,
				tags: [4],
			});
		});

		it("drops a list it empties", () => {
			const { authors: _authors, ...rest } = full;
			const next = withoutCustomId(full, { kind: "author", id: "12" });
			expect(next).toEqual(rest);
			expect("authors" in next).toBe(false);
		});

		it("changes nothing when the id is not there", () => {
			expect(withoutCustomId(full, { kind: "series", id: 3 })).toEqual(full);
			expect(withoutCustomId({}, { kind: "publisher", id: 3 })).toEqual({});
		});

		it("undoes withCustomId", () => {
			const added = withCustomId(full, { kind: "publisher", id: 2 }, NO_IDS);
			expect(added.publishers).toEqual([9, 2]);
			expect(withoutCustomId(added, { kind: "publisher", id: 2 })).toEqual(
				full,
			);
		});
	});

	describe("withoutCustomIds", () => {
		it("clears the four lists and keeps text, sort and unread-only", () => {
			const next = withoutCustomIds(full);
			expect(next).toEqual({ q: "dune", sort: "addedNewest", unread: true });
			expect(Object.keys(next)).toEqual(["q", "sort", "unread"]);
		});

		it("leaves a search without ids as it is", () => {
			expect(withoutCustomIds({ q: "" })).toEqual({ q: "" });
			expect(withoutCustomIds({})).toEqual({});
		});
	});

	it("writes searches that parse back to themselves", () => {
		const written: BookPageSearch[] = [
			withQuery(full, "arrakis", plain),
			withQuery(full, "", saved),
			withQuery(full, "", plain),
			withSortOrder(full, "nameAz", saved),
			withSortOrder(full, "nameZa", saved),
			withoutSortOrder(full),
			withHideRead(full, false, saved),
			withHideRead(full, true, saved),
			withoutHideRead(full),
			withCustomId(full, { kind: "author", id: "13" }, NO_IDS),
			withCustomId({}, { kind: "tag", id: 1 }, NO_IDS),
			withoutCustomId(full, { kind: "series", id: 4 }),
			withoutCustomId(full, { kind: "tag", id: 3 }),
			withoutCustomIds(full),
		];
		for (const search of written) {
			expect(parseBookPageSearch(search)).toEqual(search);
			expect(hasNoUndefinedValues(search)).toBe(true);
			expect(Object.keys(parseBookPageSearch(search))).toEqual(
				Object.keys(search),
			);
		}
	});

	it("clean up a messy search while changing it", () => {
		const messy = {
			tags: [3, 3, "x"],
			authors: [],
			sort: "bogus",
			q: undefined,
			junk: 1,
		} as unknown as BookPageSearch;
		const cleaned = [
			withQuery(messy, "", plain),
			withSortOrder(messy, "authorAz", plain),
			withoutSortOrder(messy),
			withHideRead(messy, false, plain),
			withoutHideRead(messy),
			withCustomId(messy, { kind: "tag", id: 3 }, NO_IDS),
			withoutCustomId(messy, { kind: "tag", id: 9 }),
		];
		for (const search of cleaned) {
			expect(search).toEqual({ tags: [3] });
			expect(Object.keys(search)).toEqual(["tags"]);
		}
		expect(Object.keys(withoutCustomIds(messy))).toEqual([]);
	});

	it("do not change the search they are given", () => {
		const search: BookPageSearch = { tags: [3, 4], q: "dune", sort: "nameAz" };
		const before = structuredClone(search);
		withQuery(search, "x", plain);
		withSortOrder(search, "nameZa", plain);
		withoutSortOrder(search);
		withHideRead(search, true, plain);
		withCustomId(search, { kind: "tag", id: 9 }, NO_IDS);
		withoutCustomId(search, { kind: "tag", id: 3 });
		withoutCustomIds(search);
		expect(search).toEqual(before);
	});

	it("follow the page's own base through a view", () => {
		const shelf = some(shelfOf({ query: "dragon", sortOrder: "nameZa" }));
		const viewOf = (search: BookPageSearch) =>
			bookPageView({ place: SHELF, search, shelf, prefs: PREFS });

		const cleared = withQuery({}, "", viewOf({}).base);
		expect(cleared).toEqual({ q: "" });
		expect(viewOf(cleared).query).toBe("");
		expect(viewOf(cleared).customised).toBe(true);

		const retyped = withQuery(cleared, "dragon", viewOf(cleared).base);
		expect(retyped).toEqual({});
		expect(viewOf(retyped).customised).toBe(false);

		const resorted = withSortOrder({}, "addedNewest", viewOf({}).base);
		expect(viewOf(resorted).sortOrder).toBe("addedNewest");
		expect(withSortOrder(resorted, "nameZa", viewOf(resorted).base)).toEqual(
			{},
		);
	});

	it("drop the param off a shelf once the preference holds the value", () => {
		const prefs: BookPagePrefs = { sortOrder: "nameZa", hideRead: true };
		const base = bookPageBase(ALL_BOOKS, noShelf, prefs);
		expect(withSortOrder({ sort: "nameAz", q: "x" }, "nameZa", base)).toEqual({
			q: "x",
		});
		expect(withHideRead({ unread: false }, true, base)).toEqual({});
	});
});

describe("bookPageTokens", () => {
	const names: SubjectNames = {
		authors: [
			{ id: "12", name: "Ursula K. Le Guin", sortable_name: "", book_count: 3 },
			{ id: "13", name: "Frank Herbert", sortable_name: "", book_count: 6 },
		],
		series: [{ id: 4, name: "Earthsea", book_count: 5 }],
		tags: [
			{ id: 3, name: "Fantasy", book_count: 9 },
			{ id: 7, name: "Dragons", book_count: 2 },
		],
		publishers: [{ id: 9, name: "Ace", book_count: 4 }],
	};
	const nothingLoaded: SubjectNames = {
		authors: null,
		series: null,
		tags: null,
		publishers: null,
	};
	const viewOf = (
		place: Place,
		search: BookPageSearch,
		shelf: Option<SmartShelf> = none(),
	) => bookPageView({ place, search, shelf, prefs: PREFS });

	it("has no tokens on a bare page", () => {
		expect(bookPageTokens(ALL_BOOKS, viewOf(ALL_BOOKS, {}), names)).toEqual([]);
	});

	it("does not make a token of a subject page's own subject", () => {
		for (const place of [AUTHOR, SERIES, TAG, PUBLISHER]) {
			expect(bookPageTokens(place, viewOf(place, {}), names)).toEqual([]);
		}
	});

	it("makes a removable token of each custom id, by kind", () => {
		const search = { publishers: [9], tags: [3], series: [4], authors: ["12"] };
		expect(bookPageTokens(ALL_BOOKS, viewOf(ALL_BOOKS, search), names)).toEqual(
			[
				{
					kind: "author",
					id: "12",
					key: "author:12",
					label: "Author: Ursula K. Le Guin",
					title: "Showing only books by this author",
					removable: true,
				},
				{
					kind: "series",
					id: 4,
					key: "series:4",
					label: "Series: Earthsea",
					title: "Books are sorted in series order while this filter is active",
					removable: true,
				},
				{
					kind: "tag",
					id: 3,
					key: "tag:3",
					label: "Tag: Fantasy",
					title: "Showing only books with this tag",
					removable: true,
				},
				{
					kind: "publisher",
					id: 9,
					key: "publisher:9",
					label: "Publisher: Ace",
					title: "Showing only books from this publisher",
					removable: true,
				},
			],
		);
	});

	it("keeps the custom tokens of a subject page beside its heading", () => {
		const tokens = bookPageTokens(
			TAG,
			viewOf(TAG, { tags: [3, 7], authors: ["13"] }),
			names,
		);
		expect(tokens.map((token) => token.label)).toEqual([
			"Author: Frank Herbert",
			"Tag: Fantasy",
		]);
		expect(tokens.every((token) => token.removable)).toBe(true);
	});

	it("puts a shelf's fixed tokens before the removable ones", () => {
		const shelf = some(shelfOf({ tagIds: [7], publisherIds: [9] }));
		const tokens = bookPageTokens(
			SHELF,
			viewOf(SHELF, { authors: ["12"], tags: [3, 7] }, shelf),
			names,
		);
		expect(
			tokens.map(({ label, removable }) => ({ label, removable })),
		).toEqual([
			{ label: "Tag: Dragons", removable: false },
			{ label: "Publisher: Ace", removable: false },
			{ label: "Author: Ursula K. Le Guin", removable: true },
			{ label: "Tag: Fantasy", removable: true },
		]);
	});

	it("says in a fixed token's title that the shelf holds it", () => {
		const shelf = some(
			shelfOf({
				authorIds: ["12"],
				seriesIds: [4],
				tagIds: [7],
				publisherIds: [9],
			}),
		);
		const tokens = bookPageTokens(SHELF, viewOf(SHELF, {}, shelf), names);
		expect(tokens.map((token) => token.title)).toEqual([
			"This shelf shows only books by this author",
			"This shelf shows only books in this series, in series order",
			"This shelf shows only books with this tag",
			"This shelf shows only books from this publisher",
		]);
		expect(tokens.some((token) => token.removable)).toBe(false);
	});

	it("makes tokens of a legacy shelf's single ids", () => {
		const shelf = some(shelfOf({ tagId: 7, authorId: "13" }));
		const tokens = bookPageTokens(SHELF, viewOf(SHELF, {}, shelf), names);
		expect(tokens.map((token) => token.label)).toEqual([
			"Author: Frank Herbert",
			"Tag: Dragons",
		]);
	});

	it("gives every token a different key", () => {
		const shelf = some(shelfOf({ authorIds: ["7"], tagIds: [7] }));
		const tokens = bookPageTokens(
			SHELF,
			viewOf(
				SHELF,
				{ authors: ["3"], series: [7, 3], tags: [3], publishers: [7, 3] },
				shelf,
			),
			names,
		);
		const keys = tokens.map((token) => token.key);
		expect(keys).toHaveLength(8);
		expect(new Set(keys).size).toBe(8);
	});

	it("gives a token one key whether it is custom or saved", () => {
		const custom = bookPageTokens(
			SHELF,
			viewOf(SHELF, { tags: [3] }, some(shelfOf())),
			names,
		);
		const saved = bookPageTokens(
			SHELF,
			viewOf(SHELF, {}, some(shelfOf({ tagIds: [3] }))),
			names,
		);
		expect(custom.map((token) => token.key)).toEqual(["tag:3"]);
		expect(saved.map((token) => token.key)).toEqual(["tag:3"]);
	});

	it("labels a token by its kind while the lists have not loaded", () => {
		const search = { authors: ["12"], series: [4], tags: [3], publishers: [9] };
		expect(
			bookPageTokens(ALL_BOOKS, viewOf(ALL_BOOKS, search), nothingLoaded).map(
				(token) => token.label,
			),
		).toEqual(["Author", "Series", "Tag", "Publisher"]);
	});

	it("labels a token by its kind when its list has no such id", () => {
		const search = {
			authors: ["99"],
			series: [99],
			tags: [99],
			publishers: [99],
		};
		expect(
			bookPageTokens(ALL_BOOKS, viewOf(ALL_BOOKS, search), names).map(
				(token) => token.label,
			),
		).toEqual(["Author", "Series", "Tag", "Publisher"]);
	});

	it("names the tokens whose lists are loaded, the others by kind", () => {
		const search = { authors: ["12"], tags: [3] };
		expect(
			bookPageTokens(ALL_BOOKS, viewOf(ALL_BOOKS, search), {
				...names,
				tags: null,
			}).map((token) => token.label),
		).toEqual(["Author: Ursula K. Le Guin", "Tag"]);
	});

	it("never shows one id twice, even from lists that overlap", () => {
		const tokens = bookPageTokens(
			SHELF,
			{
				builtIn: { ...NO_IDS, tagIds: [7] },
				custom: { ...NO_IDS, tagIds: [7, 3] },
			},
			names,
		);
		expect(tokens.map((token) => token.key)).toEqual(["tag:7", "tag:3"]);
		expect(tokens.map((token) => token.removable)).toEqual([false, true]);
	});

	it("hands a removable token straight to withoutCustomId", () => {
		const search: BookPageSearch = { tags: [3, 7], authors: ["12"] };
		const [author] = bookPageTokens(
			ALL_BOOKS,
			viewOf(ALL_BOOKS, search),
			names,
		);
		expect(author).toBeDefined();
		if (author === undefined) return;
		expect(withoutCustomId(search, author)).toEqual({ tags: [3, 7] });
	});
});

describe("bookPageTitle", () => {
	const names: SubjectNames = {
		authors: [
			{ id: "12", name: "Ursula K. Le Guin", sortable_name: "", book_count: 3 },
		],
		series: [{ id: 4, name: "Earthsea", book_count: 5 }],
		tags: [{ id: 7, name: "Dragons", book_count: 2 }],
		publishers: [{ id: 3, name: "Ace", book_count: 4 }],
	};

	it("gives All Books no heading", () => {
		expect(bookPageTitle(ALL_BOOKS, names, noShelf)).toEqual({ kind: "none" });
	});

	it("names each subject", () => {
		expect(bookPageTitle(AUTHOR, names, noShelf)).toEqual({
			kind: "named",
			name: "Ursula K. Le Guin",
		});
		expect(bookPageTitle(SERIES, names, noShelf)).toEqual({
			kind: "named",
			name: "Earthsea",
		});
		expect(bookPageTitle(TAG, names, noShelf)).toEqual({
			kind: "named",
			name: "Dragons",
		});
		expect(bookPageTitle(PUBLISHER, names, noShelf)).toEqual({
			kind: "named",
			name: "Ace",
		});
	});

	it("waits for a list that has not loaded", () => {
		const loading: SubjectNames = {
			authors: null,
			series: null,
			tags: null,
			publishers: null,
		};
		for (const place of [AUTHOR, SERIES, TAG, PUBLISHER]) {
			expect(bookPageTitle(place, loading, noShelf)).toEqual({
				kind: "pending",
			});
		}
	});

	it("waits only for the subject's own list", () => {
		expect(bookPageTitle(TAG, { ...names, publishers: null }, noShelf)).toEqual(
			{ kind: "named", name: "Dragons" },
		);
		expect(bookPageTitle(TAG, { ...names, tags: null }, noShelf)).toEqual({
			kind: "pending",
		});
	});

	it("finds no subject once its list has loaded without the id", () => {
		expect(bookPageTitle({ kind: "author", id: "99" }, names, noShelf)).toEqual(
			{ kind: "missing" },
		);
		expect(bookPageTitle({ kind: "series", id: 99 }, names, noShelf)).toEqual({
			kind: "missing",
		});
		expect(
			bookPageTitle({ kind: "tag", id: 7 }, { ...names, tags: [] }, noShelf),
		).toEqual({ kind: "missing" });
		expect(
			bookPageTitle({ kind: "publisher", id: 99 }, names, noShelf),
		).toEqual({ kind: "missing" });
	});

	it("does not find an author under a tag's id", () => {
		expect(bookPageTitle({ kind: "author", id: "7" }, names, noShelf)).toEqual({
			kind: "missing",
		});
	});

	it("names a shelf's page after the shelf", () => {
		expect(bookPageTitle(SHELF, names, some(shelfOf()))).toEqual({
			kind: "named",
			name: "Dragons",
		});
	});

	it("finds no shelf when it is missing or in another library", () => {
		expect(bookPageTitle(SHELF, names, noShelf)).toEqual({ kind: "missing" });
		const elsewhere = shelfOf({ tagIds: [7], libraryId: "lib-a" });
		expect(
			bookPageTitle(SHELF, names, shelfForPlace(SHELF, [elsewhere], "lib-b")),
		).toEqual({ kind: "missing" });
	});
});

describe("saving a shelf", () => {
	const viewOf = (
		place: Place,
		search: BookPageSearch,
		shelf: Option<SmartShelf> = none(),
	) =>
		bookPageView({
			place,
			search,
			shelf,
			prefs: { sortOrder: "addedNewest", hideRead: true },
		});

	it("saves All Books as a global shelf of text, sort and unread-only", () => {
		expect(shelfFilterOf(viewOf(ALL_BOOKS, { q: "dune" }), "lib-a")).toEqual({
			query: "dune",
			sortOrder: "addedNewest",
			hideRead: true,
		});
	});

	it("saves a subject page with its subject, scoped to the library", () => {
		expect(
			shelfFilterOf(
				viewOf(TAG, { tags: [3], authors: ["12"], sort: "nameAz" }),
				"lib-a",
			),
		).toEqual({
			query: "",
			sortOrder: "nameAz",
			hideRead: true,
			authorIds: ["12"],
			tagIds: [7, 3],
			libraryId: "lib-a",
		});
	});

	it("saves a page whose new shelf shows the same books", () => {
		const view = viewOf(AUTHOR, { tags: [3], q: "sea", unread: false });
		const shelf: SmartShelf = {
			id: "shelf-1",
			name: "Saved",
			filter: shelfFilterOf(view, "lib-a"),
		};
		const reopened = viewOf(SHELF, {}, shelfForPlace(SHELF, [shelf], "lib-a"));
		expect(reopened).toMatchObject({
			query: view.query,
			sortOrder: view.sortOrder,
			hideRead: view.hideRead,
			authorIds: view.authorIds,
			seriesIds: view.seriesIds,
			tagIds: view.tagIds,
			publisherIds: view.publisherIds,
			customised: false,
		});
	});

	describe("mergedShelfFilter", () => {
		const saved: SmartShelfFilter = {
			query: "dragon",
			sortOrder: "nameZa",
			hideRead: true,
			authorIds: ["12"],
			tagIds: [7],
			libraryId: "lib-a",
		};

		it("is the shelf itself under an empty search", () => {
			expect(mergedShelfFilter(saved, {}, "lib-a")).toEqual(saved);
		});

		it("overrides text, sort and unread-only from the search", () => {
			expect(
				mergedShelfFilter(
					saved,
					{ q: "wyvern", sort: "addedOldest", unread: false },
					"lib-a",
				),
			).toEqual({
				...saved,
				query: "wyvern",
				sortOrder: "addedOldest",
				hideRead: false,
			});
		});

		it("saves no text when q is empty over a shelf saved with text", () => {
			expect(mergedShelfFilter(saved, { q: "" }, "lib-a").query).toBe("");
		});

		it("unites the lists, the shelf's first, without duplicates", () => {
			expect(
				mergedShelfFilter(
					saved,
					{ tags: [3, 7], authors: ["12", "13"], series: [4] },
					"lib-a",
				),
			).toEqual({
				...saved,
				authorIds: ["12", "13"],
				seriesIds: [4],
				tagIds: [7, 3],
			});
		});

		it("scopes a global shelf to the library once it gains an id", () => {
			expect(mergedShelfFilter(baseFilter, { tags: [3] }, "lib-a")).toEqual({
				...baseFilter,
				tagIds: [3],
				libraryId: "lib-a",
			});
			expect(mergedShelfFilter(baseFilter, { q: "x" }, "lib-a")).toEqual({
				...baseFilter,
				query: "x",
			});
		});

		it("keeps a scoped shelf scoped when no library id is known", () => {
			expect(mergedShelfFilter(saved, { tags: [3] }, undefined).libraryId).toBe(
				"lib-a",
			);
		});

		it("rewrites a legacy shelf's single ids as lists", () => {
			const legacy: SmartShelfFilter = {
				...baseFilter,
				authorId: "12",
				seriesId: 4,
				tagId: 7,
				publisherId: 3,
				libraryId: "lib-a",
			};
			const merged = mergedShelfFilter(legacy, { tags: [3] }, "lib-a");
			expect(merged).toEqual({
				...baseFilter,
				authorIds: ["12"],
				seriesIds: [4],
				tagIds: [7, 3],
				publisherIds: [3],
				libraryId: "lib-a",
			});
			expect(Object.keys(merged)).not.toContain("tagId");
		});

		it("keeps fields another version of the app stored on the shelf", () => {
			const fromElsewhere = {
				...saved,
				formats: ["EPUB"],
				includedBookIds: ["148"],
			} as SmartShelfFilter;
			expect(mergedShelfFilter(fromElsewhere, { tags: [3] }, "lib-a")).toEqual({
				...fromElsewhere,
				tagIds: [7, 3],
			});
		});

		it("saves what the shelf's customised page shows", () => {
			const shelf = shelfOf(saved);
			const search: BookPageSearch = {
				tags: [3],
				publishers: [9],
				q: "",
				unread: false,
			};
			const view = viewOf(SHELF, search, some(shelf));
			expect(view.customised).toBe(true);
			expect(mergedShelfFilter(shelf.filter, search, "lib-a")).toEqual(
				shelfFilterOf(view, "lib-a"),
			);
		});

		it("leaves the page uncustomised once the merged filter is saved", () => {
			const search: BookPageSearch = { tags: [3], sort: "addedNewest" };
			const updated = shelfOf(mergedShelfFilter(saved, search, "lib-a"));
			const before = viewOf(SHELF, search, some(shelfOf(saved)));
			const after = viewOf(SHELF, {}, some(updated));
			expect(after.customised).toBe(false);
			expect(after.tagIds).toEqual(before.tagIds);
			expect(after.sortOrder).toBe(before.sortOrder);
			expect(after.custom).toEqual(NO_IDS);
		});

		it("does not change the shelf it merges", () => {
			const before = structuredClone(saved);
			mergedShelfFilter(saved, { tags: [3], q: "x" }, "lib-a");
			expect(saved).toEqual(before);
		});
	});
});

describe("sameSearch", () => {
	it("tells equal searches from different ones", () => {
		expect(sameSearch({}, {})).toBe(true);
		expect(sameSearch({ tags: [3], q: "x" }, { q: "x", tags: [3] })).toBe(true);
		expect(sameSearch({ tags: [3] }, { tags: [3, 4] })).toBe(false);
		expect(sameSearch({ q: "" }, {})).toBe(false);
		expect(sameSearch({ unread: false }, {})).toBe(false);
	});

	it("reads both through the parser", () => {
		expect(
			sameSearch({ authors: ["12"] }, parseBookPageSearch({ authors: 12 })),
		).toBe(true);
	});
});

describe("sort and unread-only changes", () => {
	const prefsBase: BookPageBase = {
		query: "",
		sortOrder: "authorAz",
		hideRead: false,
	};
	const shelfBase: BookPageBase = {
		query: "dragon",
		sortOrder: "nameAz",
		hideRead: true,
	};

	it("stores the preference off a shelf's page and leaves the search alone", () => {
		expect(
			sortOrderChange({ tags: [3], q: "x" }, "addedNewest", prefsBase, false),
		).toEqual({
			search: { tags: [3], q: "x" },
			preference: some("addedNewest"),
		});
		expect(hideReadChange({ q: "x" }, true, prefsBase, false)).toEqual({
			search: { q: "x" },
			preference: some(true),
		});
	});

	it("drops an override the URL brought, off a shelf's page", () => {
		expect(
			sortOrderChange(
				{ sort: "nameZa", q: "x" },
				"addedNewest",
				prefsBase,
				false,
			),
		).toEqual({ search: { q: "x" }, preference: some("addedNewest") });
		expect(hideReadChange({ unread: true }, false, prefsBase, false)).toEqual({
			search: {},
			preference: some(false),
		});
	});

	it("writes the search on a shelf's page and stores no preference", () => {
		expect(sortOrderChange({}, "addedNewest", shelfBase, true)).toEqual({
			search: { sort: "addedNewest" },
			preference: none(),
		});
		expect(hideReadChange({ tags: [3] }, false, shelfBase, true)).toEqual({
			search: { tags: [3], unread: false },
			preference: none(),
		});
	});

	it("removes the param when the choice is the shelf's saved one", () => {
		expect(
			sortOrderChange(
				{ sort: "addedNewest", q: "x" },
				"nameAz",
				shelfBase,
				true,
			),
		).toEqual({ search: { q: "x" }, preference: none() });
		expect(hideReadChange({ unread: false }, true, shelfBase, true)).toEqual({
			search: {},
			preference: none(),
		});
	});
});

describe("afterLibrarySwitch", () => {
	const scoped = shelfOf({ tagIds: [7], libraryId: "lib-a" });
	const global = shelfOf();

	it("sends every subject page to its list, whatever its search", () => {
		expect(afterLibrarySwitch(AUTHOR, undefined, {})).toEqual({
			kind: "subjectList",
			subject: "author",
		});
		expect(afterLibrarySwitch(TAG, undefined, { q: "x", tags: [3] })).toEqual({
			kind: "subjectList",
			subject: "tag",
		});
		expect(afterLibrarySwitch(SERIES, undefined, {})).toEqual({
			kind: "subjectList",
			subject: "series",
		});
		expect(afterLibrarySwitch(PUBLISHER, undefined, {})).toEqual({
			kind: "subjectList",
			subject: "publisher",
		});
	});

	it("sends the page of a shelf scoped to a library to All Books", () => {
		expect(afterLibrarySwitch(SHELF, scoped, { q: "x" })).toEqual({
			kind: "allBooks",
		});
	});

	it("keeps a global shelf's page, and All Books, when the search has no ids", () => {
		expect(afterLibrarySwitch(SHELF, global, {})).toEqual({ kind: "stay" });
		expect(
			afterLibrarySwitch(SHELF, global, { q: "x", unread: false }),
		).toEqual({ kind: "stay" });
		expect(afterLibrarySwitch(ALL_BOOKS, undefined, { q: "x" })).toEqual({
			kind: "stay",
		});
	});

	it("drops the ids a search held, and keeps its text, sort and unread-only", () => {
		expect(
			afterLibrarySwitch(ALL_BOOKS, undefined, {
				authors: ["12"],
				tags: [3],
				q: "x",
				sort: "nameZa",
			}),
		).toEqual({ kind: "search", search: { q: "x", sort: "nameZa" } });
		expect(afterLibrarySwitch(SHELF, global, { tags: [3] })).toEqual({
			kind: "search",
			search: {},
		});
	});

	it("leaves the page of a shelf that isn't there to show that", () => {
		expect(afterLibrarySwitch(SHELF, undefined, {})).toEqual({ kind: "stay" });
	});
});

describe("an empty page", () => {
	const emptyOf = (
		place: Place,
		search: BookPageSearch,
		shelf: Option<SmartShelf> = noShelf,
		prefs: BookPagePrefs = PREFS,
	) => bookPageEmpty(bookPageView({ place, search, shelf, prefs }));

	it("blames the text first", () => {
		expect(
			emptyOf(ALL_BOOKS, { q: " dragon ", tags: [3], unread: true }),
		).toEqual({ kind: "search", text: "dragon" });
	});

	it("does not blame text that is only spaces", () => {
		expect(emptyOf(ALL_BOOKS, { q: "  ", tags: [3] })).toEqual({
			kind: "customFilters",
		});
	});

	it("blames a shelf's saved text on its page", () => {
		expect(emptyOf(SHELF, {}, some(shelfOf({ query: "dragon" })))).toEqual({
			kind: "search",
			text: "dragon",
		});
	});

	it("blames the added filters next, and not the page's own", () => {
		expect(emptyOf(AUTHOR, { tags: [3], unread: true })).toEqual({
			kind: "customFilters",
		});
		expect(emptyOf(AUTHOR, { authors: ["12"] })).toEqual({ kind: "place" });
		expect(
			emptyOf(SHELF, {}, some(shelfOf({ tagIds: [7], hideRead: false }))),
		).toEqual({ kind: "place" });
	});

	it("blames unread-only next, from the search, the shelf or the preference", () => {
		expect(emptyOf(TAG, { unread: true })).toEqual({ kind: "unreadOnly" });
		expect(emptyOf(SHELF, {}, some(shelfOf({ hideRead: true })))).toEqual({
			kind: "unreadOnly",
		});
		expect(
			emptyOf(ALL_BOOKS, {}, noShelf, { ...PREFS, hideRead: true }),
		).toEqual({ kind: "unreadOnly" });
	});

	it("is the place's own when nothing was added", () => {
		expect(emptyOf(PUBLISHER, {})).toEqual({ kind: "place" });
	});

	it("offers to clear the search, in the page's own words", () => {
		const empty = { kind: "search", text: "dragon" } as const;
		expect(bookPageEmptyCopy(ALL_BOOKS, empty)).toMatchObject({
			title: "No books match “dragon”",
			action: some("Clear search"),
		});
		expect(bookPageEmptyCopy(AUTHOR, empty).title).toBe(
			"No books here match “dragon”",
		);
	});

	it("never offers all books off All Books", () => {
		const places = [AUTHOR, SERIES, TAG, PUBLISHER, SHELF];
		const empties = [
			{ kind: "search", text: "x" },
			{ kind: "customFilters" },
			{ kind: "unreadOnly" },
			{ kind: "place" },
		] as const;
		for (const place of places)
			for (const empty of empties) {
				const { action } = bookPageEmptyCopy(place, empty);
				expect(action.isSome ? action.value : "").not.toMatch(/all books/i);
			}
		expect(bookPageEmptyCopy(ALL_BOOKS, { kind: "unreadOnly" }).action).toEqual(
			some("Show all books"),
		);
		expect(bookPageEmptyCopy(TAG, { kind: "unreadOnly" }).action).toEqual(
			some("Show finished books"),
		);
	});

	it("has no button when the place itself has no books", () => {
		for (const place of [ALL_BOOKS, AUTHOR, SERIES, TAG, PUBLISHER, SHELF])
			expect(bookPageEmptyCopy(place, { kind: "place" }).action).toEqual(
				none(),
			);
		expect(bookPageEmptyCopy(TAG, { kind: "place" }).title).toBe(
			"No books with this tag",
		);
	});
});

describe("hasSubjectIds", () => {
	it("is true with any id in any list", () => {
		expect(hasSubjectIds(NO_IDS)).toBe(false);
		expect(hasSubjectIds({ ...NO_IDS, publisherIds: [3] })).toBe(true);
		expect(hasSubjectIds({ ...NO_IDS, authorIds: ["12"] })).toBe(true);
	});
});

describe("showsShelf", () => {
	it("is true only on that shelf's page", () => {
		const onShelf = bookPageMatch("/shelves/$shelfId", { shelfId: "shelf-1" });
		expect(showsShelf(onShelf, "shelf-1")).toBe(true);
		expect(showsShelf(onShelf, "shelf-2")).toBe(false);
		expect(showsShelf(bookPageMatch("/", {}), "shelf-1")).toBe(false);
		expect(showsShelf(bookPageMatch("/settings", {}), "shelf-1")).toBe(false);
	});
});

describe("showingPageOf", () => {
	it("reads a book page and its search from the router's match", () => {
		expect(
			showingPageOf({
				routeId: "/tags/$tagId",
				params: { tagId: "7" },
				search: { authors: [12], q: "x", page: 2 },
			}),
		).toEqual({
			bookPage: { kind: "page", place: TAG },
			search: { authors: ["12"], q: "x" },
		});
	});

	it("keeps the search of a subject page whose id is bad", () => {
		expect(
			showingPageOf({
				routeId: "/tags/$tagId",
				params: { tagId: "abc" },
				search: { q: "x" },
			}),
		).toEqual({
			bookPage: { kind: "invalid", subject: "tag" },
			search: { q: "x" },
		});
	});

	it("is no book page, with no search, on other pages and with no match", () => {
		const none_ = { bookPage: { kind: "none" }, search: {} };
		expect(
			showingPageOf({ routeId: "/authors/", params: {}, search: { q: "x" } }),
		).toEqual(none_);
		expect(showingPageOf(undefined)).toEqual(none_);
	});
});

describe("unavailable pages", () => {
	it("names what is missing and where the button leads", () => {
		expect(unavailablePageCopy("author")).toMatchObject({
			title: "Author not found",
			action: "Show all authors",
		});
		expect(unavailablePageExit("author")).toEqual({ to: "/authors" });
		expect(unavailablePageExit("series")).toEqual({ to: "/series" });
		expect(unavailablePageExit("tag")).toEqual({ to: "/tags" });
		expect(unavailablePageExit("publisher")).toEqual({ to: "/publishers" });
	});

	it("sends an unavailable shelf's page to All Books", () => {
		expect(unavailablePageCopy("shelf")).toMatchObject({
			title: "This shelf isn’t available",
			action: "Show all books",
		});
		expect(unavailablePageExit("shelf")).toEqual({ to: "/" });
	});
});
