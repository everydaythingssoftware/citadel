import { describe, expect, it } from "vitest";
import type { FilterValuePage } from "@/bindings";
import {
	addValue,
	EMPTY_CATALOG,
	type FilterCatalog,
	type FilterState,
	type FilterValue,
	NO_VALUE,
	NO_VIEW_FILTER_STATE,
} from "./filter-conditions";
import {
	buildFilterCatalog,
	filterMenuRows,
	foundCatalog,
	menuFields,
	rangeToggleValues,
	shiftToggleRange,
} from "./filter-menu";
import {
	fieldsInScope,
	filterScope,
	latestOnly,
	optionEntries,
	rememberFilterValues,
	scopeKey,
	serverSearch,
} from "./filter-values";
import { pageGridFilter } from "./page-grid-filter";
import { NO_MEMBERS } from "./shelf-members";
import type { ShownView } from "./shelves";

const view = (overrides: Partial<ShownView> = {}): ShownView => ({
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
	route: {},
	...overrides,
});

const scopeOf = (
	shown: ShownView,
	options: {
		text?: string;
		members?: { included: string[]; excluded: string[] };
		layer?: { view: ShownView; text: string };
		bySeries?: boolean;
	} = {},
) =>
	filterScope(
		pageGridFilter({
			view: shown,
			text: options.text ?? "",
			members: options.members ?? NO_MEMBERS,
			layer: options.layer ?? null,
			bySeries: options.bySeries ?? false,
		}),
	);

describe("the books whose values the Filter menu offers", () => {
	it("are an author's books on their page, however they are sorted", () => {
		const scope = scopeOf(view({ route: { authors: ["12"] } }));
		expect(scope).toMatchObject({
			author_ids: ["12"],
			text: null,
			limit: null,
			offset: 0,
		});
		expect(
			scopeOf(view({ route: { authors: ["12"] }, sortOrder: "nameZa" }), {
				bySeries: true,
			}),
		).toEqual(scope);
	});

	it("are a series', a tag's or a publisher's books on their pages", () => {
		expect(scopeOf(view({ route: { series: [3] } })).series_ids).toEqual([3]);
		expect(
			scopeOf(view({ route: { tags: [5], scope: "tags" } })).tag_ids,
		).toEqual([5]);
		expect(
			scopeOf(view({ route: { publishers: [7], scope: "publishers" } }))
				.publisher_ids,
		).toEqual([7]);
	});

	it("are a shelf's: its rules, plus books added, less books left out", () => {
		const scope = scopeOf(
			view({
				route: { tags: [1, 2], anyOf: ["tags"], notAuthors: ["9"] },
				languages: ["fra"],
				hideRead: true,
			}),
			{ members: { included: ["40"], excluded: ["41"] } },
		);
		expect(scope).toMatchObject({
			tag_ids: [1, 2],
			match_any: ["Tags"],
			excluded_author_ids: ["9"],
			languages: ["fra"],
			hide_read: true,
			include_book_ids: ["40"],
			exclude_book_ids: ["41"],
		});
	});

	it("are a shelf's narrowed by its temporary filters", () => {
		// The layer narrows the shelf, books added by hand included, as the
		// grid does; the server offers its values from those books.
		const scope = scopeOf(view({ route: { tags: [1] } }), {
			members: { included: ["40"], excluded: ["41"] },
			layer: {
				view: view({ route: { tags: [2] }, readState: "Unread" }),
				text: " dune ",
			},
		});
		expect(scope).toMatchObject({
			tag_ids: [1],
			read_state: null,
			include_book_ids: ["40"],
			exclude_book_ids: ["41"],
			narrow: { tag_ids: [2], read_state: "Unread", text: "dune" },
		});
	});

	it("are All Books' with chips and the text typed in Find", () => {
		const scope = scopeOf(
			view({
				route: { tags: [3], notTags: [4] },
				formats: ["EPUB", "PDF"],
				viewAnyOf: ["formats", "languages"],
			}),
			{ text: "  dune " },
		);
		expect(scope).toMatchObject({
			text: "dune",
			tag_ids: [3],
			excluded_tag_ids: [4],
			formats: ["EPUB", "PDF"],
			// Languages has one value or none: any of means nothing there.
			match_any: ["Formats"],
		});
	});

	it("are listed again after a write to the library", () => {
		const scope = scopeOf(view());
		expect(scopeKey(scope, 1)).not.toBe(scopeKey(scope, 2));
		expect(scopeKey(scope, 1)).toBe(scopeKey(scopeOf(view()), 1));
	});
});

describe("reading the values in view", () => {
	const page: FilterValuePage = {
		values: [
			{ value: "12", name: "James S. A. Corey" },
			{ value: "13", name: "Daniel Abraham" },
		],
		more: false,
	};
	const place = { field: "authors", value: "12" } as const;

	it("leaves out the page's own place", () => {
		expect(optionEntries("authors", page, place)).toEqual([
			{ value: "13", label: "Daniel Abraham" },
		]);
		expect(optionEntries("authors", page, null)).toHaveLength(2);
	});

	it("takes languages' names from the server and names formats", () => {
		expect(
			optionEntries(
				"languages",
				{ values: [{ value: "fra", name: "French" }], more: false },
				null,
			),
		).toEqual([{ value: "fra", label: "French" }]);
		expect(
			optionEntries(
				"formats",
				{ values: [{ value: "epub", name: "epub" }], more: false },
				null,
			),
		).toEqual([{ value: "epub", label: "EPUB" }]);
	});

	it("searches every field on the server, languages included", () => {
		expect(serverSearch("  ")).toBeNull();
		expect(serverSearch(" fan ")).toBe("fan");
		expect(serverSearch("fre")).toBe("fre");
	});

	it("puts None first when a book in scope has no value", () => {
		const series: FilterValuePage = {
			values: [{ value: 3, name: "Earthsea" }],
			more: false,
			has_empty: true,
		};
		expect(optionEntries("series", series, null)).toEqual([
			{ value: NO_VALUE, label: "None" },
			{ value: 3, label: "Earthsea" },
		]);
		expect(
			optionEntries("series", { ...series, has_empty: false }, null),
		).toEqual([{ value: 3, label: "Earthsea" }]);
	});

	it("offers None for what is typed only when it starts None", () => {
		const series: FilterValuePage = {
			values: [],
			more: false,
			has_empty: true,
		};
		expect(optionEntries("series", series, null, "no")).toHaveLength(1);
		expect(optionEntries("series", series, null, "None")).toHaveLength(1);
		expect(optionEntries("series", series, null, "earth")).toEqual([]);
		expect(optionEntries("series", series, null, "one")).toEqual([]);
	});

	it("never offers None in the place's own field", () => {
		expect(
			optionEntries("authors", { ...page, has_empty: true }, place),
		).toEqual([{ value: "13", label: "Daniel Abraham" }]);
	});

	it("offers the place's field only with values besides the place", () => {
		expect(
			fieldsInScope(["Authors", "Series"], place, {
				values: [{ value: "12", name: "James S. A. Corey" }],
				more: false,
			}),
		).toEqual(["series"]);
		expect(fieldsInScope(["Authors", "Series"], place, page)).toEqual([
			"authors",
			"series",
		]);
		expect(fieldsInScope(["Tags", "Formats"], null, null)).toEqual([
			"tags",
			"formats",
		]);
	});
});

describe("the fields the Filter menu offers", () => {
	const catalog: FilterCatalog = {
		...EMPTY_CATALOG,
		status: [{ value: "Unread", label: "Unread" }],
		sequence: [{ value: "Standalone", label: "Standalone" }],
	};
	const empty: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };

	it("are the value fields with values in view, then status and place in series", () => {
		expect(menuFields(["series", "tags"], catalog, empty, false)).toEqual([
			"series",
			"tags",
			"status",
			"sequence",
		]);
		expect(menuFields(null, catalog, empty, false)).toEqual([
			"status",
			"sequence",
		]);
	});

	it("leave out place in series on a series' page unless it is on", () => {
		expect(menuFields(["tags"], catalog, empty, true)).toEqual([
			"tags",
			"status",
		]);
	});
});

describe("type-to-filter", () => {
	const empty: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };
	const catalog: FilterCatalog = {
		...EMPTY_CATALOG,
		// Names of values that are on: never offered as found values.
		authors: [{ value: "a9", label: "Fay Weldon" }],
	};

	it("finds only the values found among the books in view", () => {
		const found = foundCatalog(catalog, {
			tags: [
				{ value: 1, label: "Fantasy" },
				{ value: 2, label: "Fairy tales" },
			],
		});
		const rows = filterMenuRows(
			"fa",
			found,
			["authors", "tags"],
			addValue(empty, "tags", 2),
		);
		expect(rows.map((row) => `${row.fieldLabel} › ${row.label}`)).toEqual([
			"Tag › Fantasy",
		]);
	});
});

describe("latestOnly", () => {
	const deferred = <TValue>() => {
		let resolve: (value: TValue) => void = () => {};
		let reject: (error: Error) => void = () => {};
		const promise = new Promise<TValue>((yes, no) => {
			resolve = yes;
			reject = no;
		});
		return { promise, resolve, reject };
	};

	it("drops an answer that lands after a later call started", async () => {
		const first = deferred<string>();
		const second = deferred<string>();
		const calls = [first, second];
		const load = latestOnly((_search: string) => {
			const next = calls.shift();
			if (next === undefined) throw new Error("no call expected");
			return next.promise;
		});
		const older = load("fa");
		const newer = load("fan");
		second.resolve("fan's values");
		first.resolve("fa's values");
		expect(await newer).toEqual({ isSome: true, value: "fan's values" });
		expect(await older).toEqual({ isSome: false, value: null });
	});

	it("drops an older call's failure, and passes on the latest's", async () => {
		const first = deferred<string>();
		const second = deferred<string>();
		const calls = [first, second];
		const load = latestOnly(() => {
			const next = calls.shift();
			if (next === undefined) throw new Error("no call expected");
			return next.promise;
		});
		const older = load();
		const newer = load();
		first.reject(new Error("gone"));
		second.reject(new Error("offline"));
		expect(await older).toEqual({ isSome: false, value: null });
		await expect(newer).rejects.toThrow("offline");
	});
});

describe("the value scope with a filter expression", () => {
	it("carries the shelf's rules into the query", () => {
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
		const scope = scopeOf(view({ route: { tags: [1] }, rules }));
		expect(scope.rules).toEqual({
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
		expect(scope.tag_ids).toEqual([1]);
	});
});

describe("remembered filter value names", () => {
	it("names active chips from listFilterValues before store lists load", () => {
		rememberFilterValues("tags", [{ value: "991", name: "Fantasy" }]);
		const state: FilterState = {
			route: { tags: [991] },
			view: NO_VIEW_FILTER_STATE,
		};
		const catalog = buildFilterCatalog(
			{
				authors: null,
				series: null,
				tags: null,
				publishers: null,
				placeFacets: null,
			},
			state,
		);
		expect(catalog.tags).toEqual([{ value: 991, label: "Fantasy" }]);
	});

	it("prefers loaded store names over remembered fallback names", () => {
		rememberFilterValues("tags", [{ value: "992", name: "Old Name" }]);
		const state: FilterState = {
			route: { tags: [992] },
			view: NO_VIEW_FILTER_STATE,
		};
		const catalog = buildFilterCatalog(
			{
				authors: null,
				series: null,
				tags: [{ id: 992, name: "Updated Name" }],
				publishers: null,
				placeFacets: null,
			},
			state,
		);
		expect(catalog.tags).toEqual([{ value: 992, label: "Updated Name" }]);
	});
});

describe("rangeToggleValues", () => {
	const rows = [
		{ key: "1", value: 1, label: "Ender Series", ticked: true },
		{ key: "2", value: 2, label: "Ender's Game", ticked: false },
		{ key: "3", value: 3, label: "The Expanse", ticked: true },
		{ key: "4", value: 4, label: "The Handmaid's Tale", ticked: false },
		{ key: "5", value: 5, label: "Themis Files", ticked: false },
	];

	it("returns only unticked values in range when ticking downward or upward", () => {
		expect(rangeToggleValues(rows, 1, 4, true)).toEqual([2, 4]);
		expect(rangeToggleValues(rows, 4, 1, true)).toEqual([2, 4]);
	});

	it("returns only ticked values in range when unticking", () => {
		expect(rangeToggleValues(rows, 1, 4, false)).toEqual([1, 3]);
	});

	it("returns null if the anchor is no longer visible", () => {
		expect(rangeToggleValues(rows, 99, 4, true)).toBeNull();
	});
});

describe("Shift-clicking a picker range", () => {
	const values = [1, 2, 3, 4, 5];
	const rowsWith = (ticked: readonly FilterValue[]) =>
		values.map((value) => ({
			key: String(value),
			value,
			label: `Value ${value}`,
			ticked: ticked.includes(value),
		}));

	it("ticks 1..5 then unticks 1..5 when Shift-clicking back to 1", () => {
		const clickedOne = rowsWith([1]);
		const down = shiftToggleRange(clickedOne, { value: 1, ticked: true }, 5);
		expect(down).toEqual({
			values: [2, 3, 4, 5],
			anchor: { value: 5, ticked: true },
		});
		if (down === null) throw new Error("expected a range");

		const allTicked = rowsWith([1, ...down.values]);
		const back = shiftToggleRange(allTicked, down.anchor, 1);
		expect(back).toEqual({
			values: [1, 2, 3, 4, 5],
			anchor: { value: 1, ticked: false },
		});
	});
});
