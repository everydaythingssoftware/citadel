import { describe, expect, it } from "vitest";
import type { SmartShelfFilter } from "./platform/settings/types";
import {
	BOOK_PAGE_SIZE,
	serializeBookFilter,
	toBookQuery,
	toBookViewQuery,
} from "./book-page-cache";
import { filterScope } from "./filter-values";
import {
	filterChips,
	EMPTY_CATALOG,
	NO_VALUE,
	NO_VIEW_FILTER_STATE,
	pickValue,
} from "./filter-conditions";
import { pageGridFilter } from "./page-grid-filter";
import {
	EMPTY_LAYER,
	layerActive,
	layerView,
	type ShelfLayer,
} from "./shelf-layer";
import type { ShownView } from "./shelves";

const shelf: ShownView = {
	query: "",
	sortOrder: "nameAz",
	hideRead: false,
	route: { tags: [1] },
};

const members = { included: ["40", "41"], excluded: ["42"] };

const unreadFrench: ShelfLayer = {
	filters: {
		route: {},
		view: { ...NO_VIEW_FILTER_STATE, hideRead: true, languages: ["fra"] },
	},
	query: "dune",
};

const grid = (layer: ShelfLayer | null, text = "dune") =>
	pageGridFilter({
		view: shelf,
		text: "",
		members,
		layer: layer === null ? null : { view: layerView(layer, "nameAz"), text },
		bySeries: false,
	});

describe("a shelf's grid query", () => {
	it("is its rules or its books added by hand, less those left out", () => {
		expect(toBookQuery(grid(null), 0)).toMatchObject({
			tag_ids: [1],
			include_book_ids: ["40", "41"],
			exclude_book_ids: ["42"],
			narrow: null,
		});
	});

	it("keeps books added by hand under a layer, which narrows them too", () => {
		const query = toBookQuery(grid(unreadFrench), 2);
		// The shelf stays whole, books added by hand and all...
		expect(query).toMatchObject({
			tag_ids: [1],
			text: null,
			hide_read: false,
			languages: [],
			include_book_ids: ["40", "41"],
			exclude_book_ids: ["42"],
			sort: "TitleAsc",
			offset: 2 * BOOK_PAGE_SIZE,
		});
		// ...and the layer's filters and find text narrow all of it.
		expect(query.narrow).toEqual(
			expect.objectContaining({
				text: "dune",
				hide_read: true,
				languages: ["fra"],
				tag_ids: [],
			}),
		);
		expect(query.narrow).not.toHaveProperty("include_book_ids");
		expect(query.narrow).not.toHaveProperty("sort");
	});

	it("narrows by the layer's None too", () => {
		const noSeries: ShelfLayer = {
			filters: pickValue(
				{ route: {}, view: NO_VIEW_FILTER_STATE },
				"series",
				NO_VALUE,
			),
			query: "",
		};
		expect(toBookQuery(grid(noSeries, ""), 0).narrow).toMatchObject({
			text: null,
			empty_fields: ["Series"],
			match_any: ["Series"],
		});
	});

	it("searches the shelf's own saved text and the layer's at once", () => {
		const query = toBookQuery(
			pageGridFilter({
				view: { ...shelf, query: "space" },
				text: "space",
				members,
				layer: { view: layerView(unreadFrench, "nameAz"), text: "dune" },
				bySeries: false,
			}),
			0,
		);
		expect(query.text).toBe("space");
		expect(query.narrow?.text).toBe("dune");
	});

	it("passes a shelf's source matches to the query and its baseline", () => {
		const withSource = pageGridFilter({
			view: shelf,
			text: "",
			members,
			bySeries: false,
			sourceShelfId: "to-read-next",
		});
		expect(toBookQuery(withSource, 0).source_shelf_id).toBe("to-read-next");
		expect(serializeBookFilter(withSource)).not.toBe(
			serializeBookFilter(grid(null)),
		);
		const layered = pageGridFilter({
			view: shelf,
			text: "",
			members,
			layer: { view: layerView(unreadFrench, "nameAz"), text: "dune" },
			bySeries: false,
			sourceShelfId: "to-read-next",
		});
		const view = toBookViewQuery(layered, 0, {
			include: ["BaseTotal"],
		});
		expect(view.query.source_shelf_id).toBe("to-read-next");
		expect(view.base_query?.source_shelf_id).toBe("to-read-next");
	});

	it("passes draft source feeds for an Edit Shelf preview", () => {
		const feeds = [{ source: "hardcover", feedId: "status:2" }];
		const withDrafts = pageGridFilter({
			view: shelf,
			text: "",
			members,
			bySeries: false,
			onlyIncluded: true,
			draftSourceFeeds: feeds,
		});
		expect(toBookQuery(withDrafts, 0).draft_source_feeds).toEqual(feeds);
		expect(toBookQuery(withDrafts, 0).source_shelf_id).toBeNull();
		expect(serializeBookFilter(withDrafts)).not.toBe(
			serializeBookFilter(grid(null)),
		);
		const layered = pageGridFilter({
			view: shelf,
			text: "",
			members,
			layer: { view: layerView(unreadFrench, "nameAz"), text: "" },
			bySeries: false,
			draftSourceFeeds: feeds,
		});
		const view = toBookViewQuery(layered, 0, { include: ["BaseTotal"] });
		expect(view.query.draft_source_feeds).toEqual(feeds);
		expect(view.base_query?.draft_source_feeds).toEqual(feeds);
	});

	it("gets a cache key of its own for each layer", () => {
		const keys = new Set(
			[
				grid(null),
				grid(unreadFrench),
				grid(unreadFrench, "emma"),
				grid(EMPTY_LAYER, ""),
			].map(serializeBookFilter),
		);
		expect(keys.size).toBe(4);
		expect(serializeBookFilter(grid(unreadFrench))).toBe(
			serializeBookFilter(grid(unreadFrench)),
		);
	});

	// The Filter menu once read a layer's first author (or series) as the
	// page's place, as on an author's page: no chip, no narrowing on its
	// own, yet narrowing beside another filter. The value lists then came
	// from books the grid hid, and "48 books hidden by filters" followed.
	it("narrows by the layer's first author, and lists values from it", () => {
		const author = {
			...EMPTY_LAYER,
			filters: pickValue(EMPTY_LAYER.filters, "authors", "7"),
		};
		expect(filterChips(author.filters, EMPTY_CATALOG)).toHaveLength(1);
		expect(layerActive(author)).toBe(true);
		const withSeries = {
			...author,
			filters: pickValue(author.filters, "series", 3),
		};
		const scope = filterScope(grid(withSeries, ""));
		// The shelf, its books added and left out, narrowed by both.
		expect(scope).toMatchObject({
			tag_ids: [1],
			include_book_ids: ["40", "41"],
			exclude_book_ids: ["42"],
			limit: null,
		});
		expect(scope.narrow).toMatchObject({
			author_ids: ["7"],
			series_ids: [3],
		});
		expect(filterChips(withSeries.filters, EMPTY_CATALOG)).toHaveLength(2);
	});
});

describe("a manual shelf with no filter rules", () => {
	const manualView: ShownView = {
		query: "",
		sortOrder: "nameAz",
		hideRead: false,
		route: {},
	};
	const manualShelf: SmartShelfFilter = {
		query: "",
		sortOrder: "nameAz",
		hideRead: false,
		languages: [],
		formats: [],
		excludedLanguages: [],
		excludedFormats: [],
		sequence: null,
		readState: null,
		anyOf: [],
		rules: { match: "all", items: [] },
	};

	it("starts empty: onlyIncluded with no books included", () => {
		const filter = pageGridFilter({
			view: manualView,
			text: "",
			members: { included: [], excluded: [] },
			bySeries: false,
			shelf: manualShelf,
		});
		expect(filter.onlyIncluded).toBe(true);
		expect(toBookQuery(filter, 0)).toMatchObject({
			only_included: true,
			include_book_ids: [],
		});
	});

	it("shows only the books added by hand, less those left out", () => {
		const filter = pageGridFilter({
			view: manualView,
			text: "",
			members: { included: ["1", "2", "3"], excluded: ["2"] },
			bySeries: false,
			shelf: manualShelf,
		});
		expect(toBookQuery(filter, 0)).toMatchObject({
			only_included: true,
			include_book_ids: ["1", "2", "3"],
			exclude_book_ids: ["2"],
		});
	});

	it("keeps onlyIncluded under a layer, which narrows its books too", () => {
		const query = toBookQuery(
			pageGridFilter({
				view: manualView,
				text: "",
				members: { included: ["1", "2"], excluded: [] },
				layer: { view: layerView(unreadFrench, "nameAz"), text: "dune" },
				bySeries: false,
				shelf: manualShelf,
			}),
			0,
		);
		expect(query).toMatchObject({
			only_included: true,
			include_book_ids: ["1", "2"],
			narrow: expect.objectContaining({ text: "dune", hide_read: true }),
		});
	});

	it("turns rule-based once the shelf has a filter, search or rules", () => {
		const withRule = pageGridFilter({
			view: manualView,
			text: "",
			members,
			bySeries: false,
			shelf: { ...manualShelf, tagIds: [1] },
		});
		expect(withRule.onlyIncluded).toBeUndefined();
		expect(toBookQuery(withRule, 0).only_included).toBe(false);

		const withSearch = pageGridFilter({
			view: manualView,
			text: "",
			members,
			bySeries: false,
			shelf: { ...manualShelf, query: "dune" },
		});
		expect(withSearch.onlyIncluded).toBeUndefined();

		const withRules = pageGridFilter({
			view: manualView,
			text: "",
			members,
			bySeries: false,
			shelf: {
				...manualShelf,
				rules: {
					match: "all",
					items: [
						{
							kind: "condition",
							field: "tags",
							verb: "is",
							values: [1],
						},
					],
				},
			},
		});
		expect(withRules.onlyIncluded).toBeUndefined();
	});
});

describe("a shelf with a filter expression", () => {
	const rules = {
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
	const ruledShelf = { ...shelf, rules };

	it("carries the shelf's rules and puts a layer over them in narrow", () => {
		const query = toBookQuery(
			pageGridFilter({
				view: ruledShelf,
				text: "",
				members,
				layer: { view: layerView(unreadFrench, "nameAz"), text: "dune" },
				bySeries: false,
			}),
			0,
		);
		expect(query.rules).toEqual({
			match: "Any",
			items: [
				{
					kind: "Condition",
					field: "List",
					list: "Tags",
					operator: "AnyOf",
					values: [1, 2],
					none: false,
				},
			],
		});
		expect(query.narrow).toMatchObject({
			text: "dune",
			hide_read: true,
			languages: ["fra"],
			rules: null,
		});
	});

	it("carries a layer's own rules inside narrow", () => {
		const layer = {
			...unreadFrench,
			rules: {
				match: "all" as const,
				items: [
					{
						kind: "condition" as const,
						field: "formats" as const,
						verb: "is" as const,
						values: ["EPUB"],
					},
				],
			},
		};
		const query = toBookQuery(
			pageGridFilter({
				view: ruledShelf,
				text: "",
				members,
				layer: { view: layerView(layer, "nameAz"), text: "" },
				bySeries: false,
			}),
			0,
		);
		expect(query.narrow?.rules).toMatchObject({
			match: "All",
			items: [
				{
					kind: "Condition",
					field: "List",
					list: "Formats",
					operator: "AllOf",
					values: ["EPUB"],
				},
			],
		});
	});
});
