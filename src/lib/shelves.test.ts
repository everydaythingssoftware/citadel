import { describe, expect, it } from "vitest";
import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import {
	cleanRoute,
	hasRouteFilters,
	routeFiltersFromSearch,
	routeFiltersToShelf,
	sameRoute,
	shelfInLibrary,
	shelfEdited,
	shelfFilterOf,
	shelfHasRules,
	shelfMatchesRoute,
	shelfRouteFilters,
} from "./shelves";

const baseFilter: SmartShelfFilter = {
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
};

describe("shelfHasRules", () => {
	it("treats an empty shelf as a manual shelf without rules", () => {
		const empty = shelfFilterOf(
			{
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
				languages: [],
				formats: [],
				excludedLanguages: [],
				excludedFormats: [],
				sequence: null,
				readState: null,
				viewAnyOf: [],
				route: {},
			},
			"lib",
		);
		expect(shelfHasRules(empty)).toBe(false);
		expect(
			shelfHasRules({
				...empty,
				includedBookIds: ["1"],
				excludedBookIds: ["2"],
			}),
		).toBe(false);
	});

	it("detects every kind of filter rule", () => {
		expect(shelfHasRules({ ...baseFilter, query: "dune" })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, hideRead: true })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, sequence: "InSeries" })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, readState: "Read" })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, tagIds: [1] })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, excludedTagIds: [1] })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, languages: ["eng"] })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, emptyFields: ["tags"] })).toBe(true);
		expect(shelfHasRules({ ...baseFilter, tagId: 1 })).toBe(true);
		expect(
			shelfHasRules({
				...baseFilter,
				rules: {
					match: "any",
					items: [
						{
							kind: "condition",
							field: "tags",
							verb: "is",
							values: [1],
						},
					],
				},
			}),
		).toBe(true);
	});
});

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

	it("round-trips left-out values and any of through a shelf", () => {
		const route = {
			tags: [1, 2],
			notTags: [3],
			notAuthors: ["x"],
			anyOf: ["tags" as const],
		};
		const saved = shelfFilterOf(
			{
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
				languages: ["eng", "fra"],
				excludedFormats: ["PDF"],
				viewAnyOf: ["languages"],
				route,
			},
			"lib",
		);
		expect(saved).toMatchObject({
			tagIds: [1, 2],
			excludedTagIds: [3],
			excludedAuthorIds: ["x"],
			excludedFormats: ["PDF"],
			anyOf: ["tags", "languages"],
			libraryId: "lib",
		});
		expect(shelfRouteFilters(saved)).toEqual(route);
		expect(
			shelfEdited(saved, {
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
				languages: ["fra", "eng"],
				excludedFormats: ["PDF"],
				viewAnyOf: ["languages"],
				route,
			}),
		).toBe(false);
		expect(
			shelfEdited(saved, {
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
				languages: ["fra", "eng"],
				excludedFormats: ["PDF"],
				route,
			}),
		).toBe(true);
		expect(shelfMatchesRoute(saved, { ...route, anyOf: [] })).toBe(false);
	});

	it("drops any of from a list with fewer than two values", () => {
		expect(
			routeFiltersFromSearch({ tags: [1], anyOf: ["tags", "nonsense"] }),
		).toEqual({ tags: [1] });
		expect(
			routeFiltersFromSearch({ tags: [1, 2], notTags: ["3"], anyOf: ["tags"] }),
		).toEqual({ tags: [1, 2], notTags: [3], anyOf: ["tags"] });
		expect(hasRouteFilters({ notPublishers: [1] })).toBe(true);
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

describe("filter expressions in the address and shelves", () => {
	const rules = {
		match: "any" as const,
		items: [
			{
				kind: "condition" as const,
				field: "tags" as const,
				verb: "anyOf" as const,
				values: [1, 2],
			},
			{
				kind: "group" as const,
				match: "all" as const,
				items: [
					{
						kind: "condition" as const,
						field: "languages" as const,
						verb: "is" as const,
						values: ["fra"],
					},
				],
			},
		],
	};

	it("round-trips a non-flat expression through the URL and ignores flat params", () => {
		const route = routeFiltersFromSearch({
			rules: JSON.stringify(rules),
			tags: [9],
		});
		expect(route).toEqual({ rules });
		expect(routeFiltersFromSearch(JSON.parse(JSON.stringify(route)))).toEqual({
			rules,
		});
		expect(routeFiltersFromSearch({ rules })).toEqual({ rules });
	});

	it("keeps a place's scope alongside rules", () => {
		expect(
			routeFiltersFromSearch({
				rules: JSON.stringify(rules),
				scope: "authors",
				authors: ["a1"],
			}),
		).toEqual({ rules, scope: "authors", authors: ["a1"] });
	});

	it("keeps old flat URLs working as before", () => {
		expect(routeFiltersFromSearch({ tags: [1], anyOf: ["tags"] })).toEqual({
			tags: [1],
		});
		expect(routeFiltersFromSearch({ tag_id: 3, author_id: "x" })).toEqual({
			authors: ["x"],
			tags: [3],
		});
	});

	it("saves a non-flat shelf with empty flat fields and compares its rules", () => {
		const shown = {
			query: "",
			sortOrder: "authorAz" as const,
			hideRead: false,
			route: {},
			rules,
		};
		const saved = shelfFilterOf(shown, "lib");
		expect(saved.rules).toEqual(rules);
		expect(saved.languages).toEqual([]);
		expect(saved.formats).toEqual([]);
		expect(saved.anyOf).toEqual([]);
		expect(saved.tagIds).toBeUndefined();
		expect(saved.libraryId).toBe("lib");
		expect(shelfRouteFilters(saved)).toEqual({ rules });
		expect(shelfMatchesRoute(saved, { rules })).toBe(true);
		expect(shelfMatchesRoute(saved, {})).toBe(false);
		expect(shelfEdited(saved, shown)).toBe(false);
		expect(
			shelfEdited(saved, {
				...shown,
				rules: { ...rules, match: "all" },
			}),
		).toBe(true);
	});

	it("clears rules from a route completely, leaving no filters behind", () => {
		const grouped = {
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
		const withRules = routeFiltersFromSearch({
			rules: JSON.stringify(grouped),
		});
		expect(withRules).toEqual({ rules: grouped });
		expect(cleanRoute({ tags: [9], rules: grouped })).toEqual({
			rules: grouped,
		});
		const flat = routeFiltersFromSearch({ tags: [1] });
		expect(flat).toEqual({ tags: [1] });
		expect(flat.rules).toBeUndefined();
		expect(sameRoute(withRules, flat)).toBe(false);
		const cleared = routeFiltersFromSearch({});
		expect(cleared).toEqual({});
		expect(cleared.rules).toBeUndefined();
		expect(sameRoute(withRules, cleared)).toBe(false);
		expect(hasRouteFilters(withRules)).toBe(true);
		expect(hasRouteFilters(cleared)).toBe(false);
		const emptyRules = routeFiltersFromSearch({
			rules: JSON.stringify({ match: "all", items: [] }),
		});
		expect(emptyRules).toEqual({});
		expect(hasRouteFilters(emptyRules)).toBe(false);
	});

	it("keeps flat shelves writing flat params, with rules as their all-of copy", () => {
		const shown = {
			query: "",
			sortOrder: "authorAz" as const,
			hideRead: false,
			route: { tags: [7] },
		};
		const saved = shelfFilterOf(shown, "lib");
		expect(saved.tagIds).toEqual([7]);
		expect(saved.rules).toEqual({
			match: "all",
			items: [
				{
					kind: "condition",
					field: "tags",
					verb: "is",
					values: [7],
				},
			],
		});
		expect(shelfRouteFilters(saved)).toEqual({ tags: [7] });
		expect(shelfMatchesRoute(saved, { tags: [7] })).toBe(true);
		expect(shelfEdited(saved, shown)).toBe(false);
	});
});
