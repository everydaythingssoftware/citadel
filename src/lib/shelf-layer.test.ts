import { describe, expect, it } from "vitest";
import {
	addValue,
	pickValue,
	setVerb,
	POLARITY,
	VERB,
} from "./filter-conditions";
import {
	EMPTY_LAYER,
	foldLayer,
	layerActive,
	layerShown,
	membersAfterFold,
} from "./shelf-layer";
import { shelfFilterOf, shelfRouteFilters } from "./shelves";
import type { ShownView } from "./shelves";

const shelf: ShownView = {
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
	languages: ["fra"],
	formats: [],
	excludedLanguages: [],
	excludedFormats: [],
	viewAnyOf: [],
	sequence: null,
	readState: null,
	route: { tags: [1] },
};

describe("a layer over a shelf", () => {
	it("is empty until a filter or a search is laid", () => {
		expect(layerActive(EMPTY_LAYER)).toBe(false);
		expect(layerActive({ ...EMPTY_LAYER, query: "dune" })).toBe(true);
		expect(
			layerActive({
				...EMPTY_LAYER,
				filters: addValue(EMPTY_LAYER.filters, "formats", "EPUB"),
			}),
		).toBe(true);
	});

	it("is active when it temporarily leaves books out", () => {
		expect(layerActive({ ...EMPTY_LAYER, excludedBookIds: [] })).toBe(false);
		expect(layerActive({ ...EMPTY_LAYER, excludedBookIds: ["42"] })).toBe(true);
	});

	it("narrows the shelf: both sides' values hold", () => {
		const filters = pickValue(
			addValue(EMPTY_LAYER.filters, "tags", 2),
			"status",
			"Unread",
		);
		const shown = layerShown(shelf, { filters, query: "" });
		expect(shown.route).toEqual({ tags: [1, 2] });
		expect(shown.hideRead).toBe(true);
		expect(shown.languages).toEqual(["fra"]);
		expect(shown.sortOrder).toBe("authorAz");
	});

	it("keeps the shelf's any of only where the layer adds nothing to it", () => {
		const anyShelf: ShownView = {
			...shelf,
			route: { tags: [1, 3], anyOf: ["tags"] },
		};
		const other = addValue(EMPTY_LAYER.filters, "formats", "PDF");
		expect(layerShown(anyShelf, { filters: other, query: "" }).route).toEqual({
			tags: [1, 3],
			anyOf: ["tags"],
		});
		const same = addValue(EMPTY_LAYER.filters, "tags", 4);
		expect(layerShown(anyShelf, { filters: same, query: "" }).route).toEqual({
			tags: [1, 3, 4],
		});
		const layerAny = setVerb(
			addValue(addValue(EMPTY_LAYER.filters, "authors", "a"), "authors", "b"),
			"authors",
			POLARITY.include,
			VERB.anyOf,
		);
		expect(
			layerShown(shelf, { filters: layerAny, query: "" }).route.anyOf,
		).toEqual(["authors"]);
	});

	it("searches by its own text, leaving the shelf's as saved", () => {
		expect(
			layerShown({ ...shelf, query: "old" }, { ...EMPTY_LAYER, query: "new" })
				.query,
		).toBe("new");
		expect(layerShown({ ...shelf, query: "old" }, EMPTY_LAYER).query).toBe(
			"old",
		);
	});

	it("leaves out what the shelf leaves out, and what the layer does", () => {
		const out = addValue(EMPTY_LAYER.filters, "languages", "eng", "exclude");
		expect(
			layerShown(shelf, { filters: out, query: "" }).excludedLanguages,
		).toEqual(["eng"]);
	});
});

describe("Update shelf, from a layer over it", () => {
	const saved = {
		...shelfFilterOf({ ...shelf, languages: [] }, "lib"),
		includedBookIds: ["40"],
		excludedBookIds: ["42"],
	};
	const rules: ShownView = {
		...shelf,
		languages: [],
		route: shelfRouteFilters(saved),
	};
	const firstInSeries = {
		...EMPTY_LAYER,
		filters: pickValue(EMPTY_LAYER.filters, "sequence", "FirstInSeries"),
	};

	it("appends the layer's filters to the shelf's rules", () => {
		const folded = foldLayer({
			filter: saved,
			shown: rules,
			layer: firstInSeries,
			libraryId: "lib",
		});
		expect(folded).toMatchObject({ tagIds: [1], sequence: "FirstInSeries" });
	});

	it("keeps the books added and left out by hand as they are", () => {
		const folded = foldLayer({
			filter: saved,
			shown: rules,
			layer: firstInSeries,
			libraryId: "lib",
		});
		expect(folded?.includedBookIds).toEqual(["40"]);
		expect(folded?.excludedBookIds).toEqual(["42"]);
		const members = { included: ["40"], excluded: ["42"] };
		expect(membersAfterFold(members)).toEqual(members);
	});

	it("folds the books the layer temporarily leaves out into the shelf", () => {
		const folded = foldLayer({
			filter: saved,
			shown: rules,
			layer: { ...EMPTY_LAYER, excludedBookIds: ["44", "40"] },
			libraryId: "lib",
		});
		expect(folded?.excludedBookIds).toEqual(["42", "44", "40"]);
		expect(folded?.includedBookIds).toBeUndefined();
		expect(folded).toMatchObject({ tagIds: [1] });
	});

	it("offers nothing when the layer only repeats rules and members", () => {
		const repeat = {
			...EMPTY_LAYER,
			filters: addValue(EMPTY_LAYER.filters, "tags", 1),
		};
		expect(
			foldLayer({
				filter: saved,
				shown: rules,
				layer: repeat,
				libraryId: "lib",
			}),
		).toBeNull();
		expect(
			foldLayer({
				filter: saved,
				shown: rules,
				layer: EMPTY_LAYER,
				libraryId: "lib",
			}),
		).toBeNull();
		expect(
			foldLayer({
				filter: saved,
				shown: rules,
				layer: { ...EMPTY_LAYER, excludedBookIds: ["42"] },
				libraryId: "lib",
			}),
		).toBeNull();
	});

	it("folds a layer whose filters repeat the shelf but whose exclusions are new", () => {
		const folded = foldLayer({
			filter: saved,
			shown: rules,
			layer: {
				...EMPTY_LAYER,
				filters: addValue(EMPTY_LAYER.filters, "tags", 1),
				excludedBookIds: ["44"],
			},
			libraryId: "lib",
		});
		expect(folded?.excludedBookIds).toEqual(["42", "44"]);
	});
});
