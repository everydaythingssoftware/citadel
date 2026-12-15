import { describe, expect, it } from "vitest";
import { serializeBookFilter, toBookQuery } from "./book-page-cache";
import {
	addValue,
	EMPTY_CATALOG,
	type FilterCatalog,
	type FilterState,
	filterChips,
	NO_VALUE,
	NO_VIEW_FILTER_STATE,
	pickValue,
	POLARITY,
	removeChip,
	setVerb,
	VERB,
	verbMenu,
} from "./filter-conditions";
import {
	buildFilterCatalog,
	filterMenuRows,
	foundCatalog,
	pickerRows,
	shelfNameFromChips,
} from "./filter-menu";
import { pageGridFilter } from "./page-grid-filter";
import { layerShown } from "./shelf-layer";
import { NO_MEMBERS } from "./shelf-members";
import {
	routeFiltersFromSearch,
	sameRoute,
	shelfEdited,
	shelfFilterOf,
	shelfLists,
	shelfRouteFilters,
	type ShownView,
} from "./shelves";

const catalog: FilterCatalog = {
	...EMPTY_CATALOG,
	series: [{ value: 3, label: "Earthsea" }],
	tags: [
		{ value: 1, label: "Fantasy" },
		{ value: 2, label: "Classic" },
	],
	languages: [{ value: "fra", label: "French" }],
};

const empty: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };

const labels = (state: FilterState) =>
	filterChips(state, catalog).map((chip) => chip.label);

/** The page as a shelf would see it, from a filter state. */
const shownOf = (state: FilterState): ShownView => ({
	query: "",
	sortOrder: "authorAz",
	hideRead: state.view.hideRead,
	languages: [...state.view.languages],
	formats: [...state.view.formats],
	excludedLanguages: [...state.view.excludedLanguages],
	excludedFormats: [...state.view.excludedFormats],
	viewAnyOf: [...state.view.anyOf],
	emptyFields: [...state.view.emptyFields],
	excludedEmptyFields: [...state.view.excludedEmptyFields],
	route: state.route,
});

const queryOf = (state: FilterState) =>
	toBookQuery(
		pageGridFilter({
			view: shownOf(state),
			text: "",
			members: NO_MEMBERS,
			bySeries: false,
		}),
		0,
	);

describe("None in a field", () => {
	it("reads as is None and is not None", () => {
		const none = pickValue(empty, "series", NO_VALUE);
		expect(none.route).toEqual({ empty: ["series"] });
		expect(labels(none)).toEqual(["Series is None"]);
		const not = setVerb(none, "series", POLARITY.include, VERB.isNot);
		expect(not.route).toEqual({ notEmpty: ["series"] });
		expect(labels(not)).toEqual(["Series is not None"]);
	});

	it("combines with other values by any, and can't be all of them", () => {
		const both = pickValue(pickValue(empty, "tags", NO_VALUE), "tags", 1);
		expect(both.route).toEqual({
			tags: [1],
			anyOf: ["tags"],
			empty: ["tags"],
		});
		const [chip] = filterChips(both, catalog);
		expect(chip?.label).toBe("Tag is any of None and Fantasy");
		expect(chip && verbMenu(chip)).toEqual([VERB.anyOf, VERB.noneOf]);
		// Ticked after a value, None still widens the list to any of.
		const after = pickValue(pickValue(empty, "tags", 1), "tags", NO_VALUE);
		expect(sameRoute(after.route, both.route)).toBe(true);
	});

	it("leaves out books with no value as none of", () => {
		const both = pickValue(pickValue(empty, "tags", NO_VALUE), "tags", 1);
		const none = setVerb(both, "tags", POLARITY.include, VERB.noneOf);
		expect(none.route).toEqual({ notTags: [1], notEmpty: ["tags"] });
		expect(labels(none)).toEqual(["Tag is none of None and Fantasy"]);
		expect(queryOf(none)).toMatchObject({
			excluded_tag_ids: [1],
			excluded_empty_fields: ["Tags"],
			empty_fields: [],
		});
	});

	it("goes with its chip, and alone falls back to is", () => {
		const both = pickValue(pickValue(empty, "tags", NO_VALUE), "tags", 1);
		expect(removeChip(both, "tags", POLARITY.include).route).toEqual({});
		const fantasy = pickValue(both, "tags", NO_VALUE);
		expect(fantasy.route).toEqual({ tags: [1] });
	});

	it("keeps languages' and formats' None in the view", () => {
		const state = pickValue(
			pickValue(empty, "languages", NO_VALUE),
			"languages",
			"fra",
		);
		expect(state.view.emptyFields).toEqual(["languages"]);
		expect(state.view.anyOf).toEqual(["languages"]);
		expect(labels(state)).toEqual(["Language is any of None and French"]);
		const left = addValue(empty, "formats", NO_VALUE, POLARITY.exclude);
		expect(left.view.excludedEmptyFields).toEqual(["formats"]);
		expect(labels(left)).toEqual(["Format is not None"]);
	});

	it("asks the server for books with no value, any of the others", () => {
		const alone = pickValue(empty, "series", NO_VALUE);
		expect(queryOf(alone)).toMatchObject({
			series_ids: [],
			empty_fields: ["Series"],
			// Alone, None still lists the field's other values to add.
			match_any: ["Series"],
		});
		const both = pickValue(
			pickValue(empty, "languages", "fra"),
			"languages",
			NO_VALUE,
		);
		expect(queryOf(both)).toMatchObject({
			languages: ["fra"],
			empty_fields: ["Languages"],
			match_any: ["Languages"],
		});
	});

	it("gets its own cache key", () => {
		const filter = (state: FilterState) =>
			serializeBookFilter(
				pageGridFilter({
					view: shownOf(state),
					text: "",
					members: NO_MEMBERS,
					bySeries: false,
				}),
			);
		expect(filter(pickValue(empty, "series", NO_VALUE))).not.toBe(
			filter(empty),
		);
		expect(
			filter(addValue(empty, "series", NO_VALUE, POLARITY.exclude)),
		).not.toBe(filter(pickValue(empty, "series", NO_VALUE)));
	});

	it("round-trips through the address", () => {
		const both = pickValue(pickValue(empty, "tags", NO_VALUE), "tags", 1);
		const not = addValue(both, "series", NO_VALUE, POLARITY.exclude);
		const search = JSON.parse(JSON.stringify(not.route)) as unknown;
		expect(routeFiltersFromSearch(search)).toEqual(not.route);
	});

	it("round-trips through a saved shelf", () => {
		const state = addValue(
			pickValue(pickValue(empty, "tags", NO_VALUE), "formats", NO_VALUE),
			"series",
			NO_VALUE,
			POLARITY.exclude,
		);
		const shown = shownOf(state);
		const saved = shelfFilterOf(shown, "lib");
		expect(saved.emptyFields).toEqual(["tags", "formats"]);
		expect(saved.excludedEmptyFields).toEqual(["series"]);
		expect(shelfRouteFilters(saved)).toEqual(state.route);
		expect(shelfLists(saved).emptyFields).toEqual(["formats"]);
		expect(shelfEdited(saved, shown)).toBe(false);
		expect(shelfEdited(saved, { ...shown, route: { empty: ["tags"] } })).toBe(
			true,
		);
		expect(shelfEdited(saved, { ...shown, emptyFields: [] })).toBe(true);
	});

	it("lays a layer's None over a shelf's values", () => {
		const shelf = shownOf(pickValue(empty, "tags", 1));
		const layer = pickValue(empty, "tags", NO_VALUE);
		const merged = layerShown(shelf, { filters: layer, query: "" });
		// Both must hold, so all of them, as merged lists are: never wider
		// than the shelf.
		expect(merged.route).toEqual({ tags: [1], empty: ["tags"] });
	});
});

describe("None in the Filter menu", () => {
	it("is a value row, read as a path", () => {
		const rows = filterMenuRows(
			"no",
			foundCatalog(catalog, {
				series: [{ value: NO_VALUE, label: "None" }],
			}),
			["series", "tags"],
			empty,
		);
		expect(rows.map((row) => `${row.fieldLabel} › ${row.label}`)).toContain(
			"Series › None",
		);
		const chosen = rows.find((row) => row.value === NO_VALUE);
		expect(chosen?.key).toBe(`series:${NO_VALUE}`);
	});

	it("is named None when on, as the chips and pickers read it", () => {
		const state = pickValue(empty, "series", NO_VALUE);
		const names = buildFilterCatalog(
			{
				authors: [],
				series: [{ id: 3, name: "Earthsea" }],
				tags: [],
				publishers: [],
				placeFacets: null,
			},
			state,
		);
		expect(names.series).toEqual([{ value: NO_VALUE, label: "None" }]);
		const rows = pickerRows({
			field: "series",
			polarity: POLARITY.include,
			entries: [{ value: 3, label: "Earthsea" }],
			catalog: names,
			state,
			query: "",
			pinned: [NO_VALUE],
		});
		expect(rows.pinned).toEqual([
			{
				key: `series:${NO_VALUE}`,
				value: NO_VALUE,
				label: "None",
				ticked: true,
			},
		]);
		expect(rows.rest.map((row) => row.label)).toEqual(["Earthsea"]);
	});
});

describe("naming a shelf with None", () => {
	const name = (state: FilterState) =>
		shelfNameFromChips(filterChips(state, catalog), "");

	it("says what None means", () => {
		expect(
			name(pickValue(pickValue(empty, "tags", 1), "series", NO_VALUE)),
		).toBe("Fantasy and no series");
		expect(name(pickValue(empty, "tags", NO_VALUE))).toBe("No tags");
		expect(name(pickValue(pickValue(empty, "tags", NO_VALUE), "tags", 1))).toBe(
			"Fantasy or no tags",
		);
		expect(name(addValue(empty, "series", NO_VALUE, POLARITY.exclude))).toBe(
			"In a series",
		);
		expect(
			name(
				addValue(
					addValue(empty, "tags", NO_VALUE, POLARITY.exclude),
					"tags",
					2,
					POLARITY.exclude,
				),
			),
		).toBe("Tagged and not Classic");
	});
});
