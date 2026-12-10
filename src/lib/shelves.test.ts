import { describe, expect, it } from "vitest";
import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import {
	deepLinkClearsQuery,
	hasRouteFilters,
	routeFiltersFromSearch,
	routeFiltersToShelf,
	shelfInLibrary,
	shelfEdited,
	shelfLeftRoute,
	shelfMatchesRoute,
	shelfRouteFilters,
} from "./shelves";

const baseFilter: SmartShelfFilter = {
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
};

describe("shelf route filters", () => {
	it("round-trips a tag view through a shelf back to route params", () => {
		const saved = {
			...baseFilter,
			...routeFiltersToShelf({ tags: [7] }, undefined),
		};
		expect(saved.tagIds).toEqual([7]);
		expect(shelfRouteFilters(saved)).toEqual({ tags: [7] });
	});

	it("round-trips author, series and publisher views too", () => {
		const route = { authors: ["a1"], series: [2], publishers: [3] };
		const saved = { ...baseFilter, ...routeFiltersToShelf(route, undefined) };
		expect(shelfRouteFilters(saved)).toEqual(route);
	});

	it("leaves shelves saved before these fields existed unfiltered", () => {
		expect(shelfRouteFilters(baseFilter)).toEqual({});
		expect(shelfMatchesRoute(baseFilter, {})).toBe(true);
	});

	it("does not write undefined keys into the saved shelf", () => {
		expect(Object.keys(routeFiltersToShelf({}, "lib-a"))).toEqual([]);
	});

	it("matches only the exact filters of the shelf", () => {
		const shelf = { ...baseFilter, tagId: 7 };
		expect(shelfMatchesRoute(shelf, { tags: [7] })).toBe(true);
		expect(shelfMatchesRoute(shelf, {})).toBe(false);
		expect(shelfMatchesRoute(shelf, { tags: [8] })).toBe(false);
		expect(shelfMatchesRoute(shelf, { tags: [7], authors: ["a"] })).toBe(false);
		expect(shelfMatchesRoute(baseFilter, { tags: [7] })).toBe(false);
	});

	it("keeps every value, in any order, and reads one-of-each shelves", () => {
		const saved = {
			...baseFilter,
			...routeFiltersToShelf({ tags: [7, 8], authors: ["a", "b"] }, undefined),
		};
		expect(
			shelfMatchesRoute(saved, { authors: ["b", "a"], tags: [8, 7] }),
		).toBe(true);
		expect(shelfMatchesRoute(saved, { authors: ["a"], tags: [7, 8] })).toBe(
			false,
		);
		expect(
			shelfRouteFilters({ ...baseFilter, tagId: 7, authorId: "a" }),
		).toEqual({ authors: ["a"], tags: [7] });
	});

	it("opens links made before lists", () => {
		expect(
			routeFiltersFromSearch({ tag_id: 3, author_id: "x", series_id: "9" }),
		).toEqual({ authors: ["x"], series: [9], tags: [3] });
	});

	it("detects any deep-link filter", () => {
		expect(hasRouteFilters({})).toBe(false);
		expect(hasRouteFilters({ publishers: [1] })).toBe(true);
	});

	it("reads typed route filters out of an untyped search object", () => {
		expect(
			routeFiltersFromSearch({ tags: [3, 4], authors: ["x"], series: "x" }),
		).toEqual({ authors: ["x"], tags: [3, 4] });
		expect(routeFiltersFromSearch(undefined)).toEqual({});
	});
});

describe("deepLinkClearsQuery", () => {
	const tagShelf = { ...baseFilter, query: "dune", tagId: 7 };

	it("clears the query on a plain deep link", () => {
		expect(deepLinkClearsQuery({ tags: [7] }, undefined)).toBe(true);
	});

	it("keeps the shelf's own query when arriving through that shelf", () => {
		expect(deepLinkClearsQuery({ tags: [7] }, tagShelf)).toBe(false);
	});

	it("keeps it when a filter changes within the open shelf's place", () => {
		expect(deepLinkClearsQuery({ tags: [8] }, tagShelf)).toBe(false);
		expect(deepLinkClearsQuery({ tags: [7] }, baseFilter)).toBe(false);
	});

	it("clears it when a link leads to another place", () => {
		expect(deepLinkClearsQuery({ authors: ["b"] }, tagShelf)).toBe(true);
	});

	it("never clears on a route without deep-link filters", () => {
		expect(deepLinkClearsQuery({}, undefined)).toBe(false);
		expect(deepLinkClearsQuery({}, tagShelf)).toBe(false);
	});
});

describe("shelfLeftRoute", () => {
	const tagShelf = { ...baseFilter, tagId: 7 };
	const authorShelf = { ...baseFilter, authorId: "a" };

	it("leaves a shelf for another page or another place", () => {
		expect(shelfLeftRoute("/authors", {}, baseFilter)).toBe(true);
		expect(shelfLeftRoute("/", { authors: ["b"] }, authorShelf)).toBe(true);
		expect(shelfLeftRoute("/", {}, authorShelf)).toBe(true);
		expect(shelfLeftRoute("/", { series: [3] }, tagShelf)).toBe(true);
	});

	it("keeps a shelf whose filters were changed in its own place", () => {
		expect(shelfLeftRoute("/", {}, tagShelf)).toBe(false);
		expect(shelfLeftRoute("/", { tags: [8] }, tagShelf)).toBe(false);
		expect(
			shelfLeftRoute("/", { authors: ["a"], tags: [2] }, authorShelf),
		).toBe(false);
	});

	it("has nothing to leave without an active shelf", () => {
		expect(shelfLeftRoute("/authors", {}, undefined)).toBe(false);
	});
});

describe("shelfEdited", () => {
	const tagShelf = { ...baseFilter, tagId: 7 };
	const asSaved = {
		query: tagShelf.query,
		sortOrder: tagShelf.sortOrder,
		hideRead: tagShelf.hideRead,
		route: { tags: [7] },
	};

	it("is clean while the page shows the shelf as saved", () => {
		expect(shelfEdited(tagShelf, asSaved)).toBe(false);
	});

	it("notices languages and formats as lists, in any order", () => {
		const shelf = { ...tagShelf, languages: ["fra", "eng"], format: "EPUB" };
		const shown = { ...asSaved, languages: ["eng", "fra"], formats: ["EPUB"] };
		expect(shelfEdited(shelf, shown)).toBe(false);
		expect(shelfEdited(shelf, { ...shown, languages: ["eng"] })).toBe(true);
	});

	it("notices a changed search, sort, read filter or tag", () => {
		expect(shelfEdited(tagShelf, { ...asSaved, query: "x" })).toBe(true);
		expect(shelfEdited(tagShelf, { ...asSaved, sortOrder: "nameZa" })).toBe(
			true,
		);
		expect(shelfEdited(tagShelf, { ...asSaved, hideRead: true })).toBe(true);
		expect(shelfEdited(tagShelf, { ...asSaved, route: {} })).toBe(true);
	});
});

describe("shelf library scope", () => {
	it("scopes a shelf with route filters to its library", () => {
		expect(routeFiltersToShelf({ tags: [7] }, "lib-a")).toEqual({
			tagIds: [7],
			libraryId: "lib-a",
		});
	});

	it("leaves a shelf without route filters global", () => {
		expect(routeFiltersToShelf({}, "lib-a")).toEqual({});
	});

	it("lists a scoped shelf only in its own library", () => {
		const shelf = { ...baseFilter, tagId: 7, libraryId: "lib-a" };
		expect(shelfInLibrary(shelf, "lib-a")).toBe(true);
		expect(shelfInLibrary(shelf, "lib-b")).toBe(false);
		expect(shelfInLibrary(baseFilter, "lib-b")).toBe(true);
	});
});
