import { describe, expect, it } from "vitest";
import {
	addValue,
	clearFilters,
	EMPTY_CATALOG,
	type FilterCatalog,
	type FilterState,
	filterChips,
	NO_VIEW_FILTER_STATE,
	pickValue,
	POLARITY,
	removeChip,
	setVerb,
	toggleValue,
	VERB,
	verbMenu,
} from "./filter-conditions";
import { filterMenuRows, pickerRows, shelfNameFromChips } from "./filter-menu";

const catalog: FilterCatalog = {
	...EMPTY_CATALOG,
	authors: [
		{ value: "a1", label: "Ursula K. Le Guin" },
		{ value: "a2", label: "Frank Herbert" },
	],
	tags: [
		{ value: 1, label: "Fantasy" },
		{ value: 2, label: "Science fiction" },
		{ value: 3, label: "Classic" },
		{ value: 4, label: "Romance" },
	],
	languages: [
		{ value: "eng", label: "English" },
		{ value: "fra", label: "French" },
	],
	status: [
		{ value: "Unread", label: "Unread" },
		{ value: "Read", label: "Read" },
	],
};

const empty: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };

const sentences = (state: FilterState) =>
	filterChips(state, catalog).map(
		(chip) => `${chip.fieldLabel} | ${chip.verb} | ${chip.valueLabel}`,
	);

describe("filter chips", () => {
	it("reads one value as is, and its verb switches to is not", () => {
		const state = addValue(empty, "tags", 1);
		expect(sentences(state)).toEqual(["Tag | is | Fantasy"]);
		const [chip] = filterChips(state, catalog);
		expect(chip?.verbChoices).toEqual([VERB.isNot]);
		expect(chip?.label).toBe("Tag is Fantasy");
		const not = setVerb(state, "tags", POLARITY.include, VERB.isNot);
		expect(not.route).toEqual({ notTags: [1] });
		expect(sentences(not)).toEqual(["Tag | isNot | Fantasy"]);
		expect(setVerb(not, "tags", POLARITY.exclude, VERB.is).route).toEqual({
			tags: [1],
		});
	});

	it("defaults several values to all of, and widens them to any of", () => {
		const two = addValue(addValue(empty, "tags", 1), "tags", 2);
		expect(sentences(two)).toEqual(["Tag | allOf | 2 tags"]);
		const [chip] = filterChips(two, catalog);
		expect(chip?.label).toBe("Tag is all of Fantasy and Science fiction");
		expect(chip?.verbChoices).toEqual([VERB.allOf, VERB.anyOf, VERB.noneOf]);
		const any = setVerb(two, "tags", POLARITY.include, VERB.anyOf);
		expect(any.route).toEqual({ tags: [1, 2], anyOf: ["tags"] });
		expect(sentences(any)).toEqual(["Tag | anyOf | 2 tags"]);
		const none = setVerb(any, "tags", POLARITY.include, VERB.noneOf);
		expect(none.route).toEqual({ notTags: [1, 2] });
		expect(sentences(none)).toEqual(["Tag | noneOf | 2 tags"]);
	});

	it("drops any of once a list is back to one value", () => {
		const any = setVerb(
			addValue(addValue(empty, "tags", 1), "tags", 2),
			"tags",
			POLARITY.include,
			VERB.anyOf,
		);
		expect(toggleValue(any, "tags", 2, POLARITY.include).route).toEqual({
			tags: [1],
		});
	});

	it("keeps a field's values and left-out values as two chips", () => {
		const state = addValue(
			addValue(empty, "tags", 3),
			"tags",
			4,
			POLARITY.exclude,
		);
		expect(sentences(state)).toEqual([
			"Tag | is | Classic",
			"Tag | isNot | Romance",
		]);
		// Turning the left-out value into a kept one merges the chips.
		const merged = setVerb(state, "tags", POLARITY.exclude, VERB.is);
		expect(sentences(merged)).toEqual(["Tag | allOf | 2 tags"]);
	});

	it("moves a value between kept and left out, never both", () => {
		const kept = addValue(empty, "languages", "fra");
		const left = addValue(kept, "languages", "fra", POLARITY.exclude);
		expect(left.view.languages).toEqual([]);
		expect(left.view.excludedLanguages).toEqual(["fra"]);
		expect(sentences(left)).toEqual(["Language | isNot | French"]);
	});

	it("keeps languages and formats in the view, with any of", () => {
		const two = addValue(
			addValue(empty, "languages", "eng"),
			"languages",
			"fra",
		);
		const any = setVerb(two, "languages", POLARITY.include, VERB.anyOf);
		expect(any.view.anyOf).toEqual(["languages"]);
		expect(any.route).toEqual({});
		expect(removeChip(any, "languages", POLARITY.include).view).toEqual(
			NO_VIEW_FILTER_STATE,
		);
	});

	it("shows status and place in series as one choice with a fixed verb", () => {
		const unread = pickValue(empty, "status", "Unread");
		expect(unread.view.hideRead).toBe(true);
		const read = pickValue(unread, "status", "Read");
		expect(read.view).toMatchObject({ hideRead: false, readState: "Read" });
		expect(sentences(read)).toEqual(["Status | is | Read"]);
		expect(filterChips(read, catalog)[0]?.verbChoices).toEqual([]);
		expect(pickValue(read, "status", "Read").view.readState).toBeNull();
		const first = pickValue(empty, "sequence", "FirstInSeries");
		expect(sentences(first)).toEqual([
			"Place in series | is | Start of a series",
		]);
	});

	it("leaves the page's place out of the chips and never removes it", () => {
		const onAuthor: FilterState = {
			route: { authors: ["a1"], scope: "authors" },
			view: empty.view,
		};
		expect(filterChips(onAuthor, catalog)).toEqual([]);
		const two = addValue(onAuthor, "authors", "a2");
		expect(sentences(two)).toEqual(["Author | is | Frank Herbert"]);
		const removed = removeChip(two, "authors", POLARITY.include);
		expect(removed.route).toEqual({ authors: ["a1"], scope: "authors" });
		const three = addValue(two, "authors", "a3");
		// Any of would leave the place, so it isn't offered.
		expect(filterChips(three, catalog)[0]?.verbChoices).toEqual([
			VERB.allOf,
			VERB.noneOf,
		]);
	});

	it("clears every filter but the place", () => {
		const busy = pickValue(
			addValue(
				{
					route: { series: [9], tags: [1], scope: "series" },
					view: empty.view,
				},
				"formats",
				"EPUB",
			),
			"status",
			"Unread",
		);
		expect(clearFilters(busy)).toEqual({
			route: { series: [9], scope: "series" },
			view: NO_VIEW_FILTER_STATE,
		});
	});
});

describe("filter menu", () => {
	const fields = ["authors", "tags", "languages", "status"] as const;

	it("lists the fields when nothing is typed", () => {
		expect(
			filterMenuRows("", catalog, fields, empty).map((row) => row.label),
		).toEqual(["Author", "Tag", "Language", "Status"]);
	});

	it("finds fields and values together, as paths", () => {
		const rows = filterMenuRows("fr", catalog, fields, empty);
		expect(rows.map((row) => `${row.fieldLabel} › ${row.label}`)).toEqual([
			"Author › Frank Herbert",
			"Language › French",
		]);
		const tagRows = filterMenuRows("ta", catalog, fields, empty);
		expect(tagRows[0]).toMatchObject({ kind: "field", field: "tags" });
	});

	it("leaves out values already on", () => {
		const state = addValue(empty, "languages", "fra");
		expect(
			filterMenuRows("french", catalog, fields, state).map((row) => row.key),
		).toEqual([]);
	});

	const picker = (
		state: FilterState,
		query: string,
		pinned: readonly (string | number)[],
		options: { searched?: boolean; more?: boolean } = {},
	) =>
		pickerRows({
			field: "tags",
			polarity: "include",
			entries: catalog.tags,
			catalog,
			state,
			query,
			pinned,
			...options,
		});

	it("puts the values ticked on opening first, and keeps them there", () => {
		const state = addValue(empty, "tags", 3);
		const opened = picker(state, "", [3]);
		expect(opened.pinned.map((row) => row.label)).toEqual(["Classic"]);
		expect(opened.rest.map((row) => row.label)).toEqual([
			"Fantasy",
			"Science fiction",
			"Romance",
		]);
		// Ticking another value doesn't move it while the picker is open.
		const ticked = addValue(state, "tags", 4);
		const after = picker(ticked, "", [3]);
		expect(after.rest.map((row) => [row.label, row.ticked])).toEqual([
			["Fantasy", false],
			["Science fiction", false],
			["Romance", true],
		]);
		expect(picker(ticked, "sci", [3]).rest.map((row) => row.label)).toEqual([
			"Science fiction",
		]);
	});

	it("shows a ticked value the values in view don't hold, named", () => {
		const state = addValue(empty, "tags", 9);
		const rows = pickerRows({
			field: "tags",
			polarity: "include",
			entries: [{ value: 1, label: "Fantasy" }],
			catalog: { ...catalog, tags: [{ value: 9, label: "Poetry" }] },
			state,
			query: "",
			pinned: [9],
		});
		expect(rows.pinned.map((row) => [row.label, row.ticked])).toEqual([
			["Poetry", true],
		]);
		expect(rows.rest.map((row) => row.label)).toEqual(["Fantasy"]);
	});

	it("keeps values found for what is typed as found, and says when there are more", () => {
		// Values found for "fic" keep the server's order; an older list
		// narrows here until they come.
		const found = picker(empty, "fic", [], { searched: true, more: true });
		expect(found.rest.map((row) => row.label)).toEqual([
			"Fantasy",
			"Science fiction",
			"Classic",
			"Romance",
		]);
		expect(found.more).toBe(true);
		expect(picker(empty, "fic", []).rest.map((row) => row.label)).toEqual([
			"Science fiction",
		]);
	});

	it("names a new shelf from its chips", () => {
		const state = addValue(
			addValue(addValue(empty, "tags", 1), "languages", "fra"),
			"tags",
			4,
			POLARITY.exclude,
		);
		expect(shelfNameFromChips(filterChips(state, catalog), "")).toBe(
			"Fantasy, French and not Romance",
		);
		expect(shelfNameFromChips([], "")).toBe("");
		expect(shelfNameFromChips([], "dune")).toBe("“dune”");
	});
});

describe("the operator menu", () => {
	it("offers is and is not for one value, either way round", () => {
		const one = addValue(empty, "tags", 1);
		const [kept] = filterChips(one, catalog);
		expect(kept && verbMenu(kept)).toEqual([VERB.is, VERB.isNot]);
		const out = addValue(empty, "tags", 1, POLARITY.exclude);
		const [left] = filterChips(out, catalog);
		expect(left && verbMenu(left)).toEqual([VERB.is, VERB.isNot]);
	});

	it("offers all of, any of and none of for several", () => {
		const two = addValue(addValue(empty, "tags", 1), "tags", 2);
		const [chip] = filterChips(two, catalog);
		expect(chip && verbMenu(chip)).toEqual([
			VERB.allOf,
			VERB.anyOf,
			VERB.noneOf,
		]);
	});

	it("has none for a one-choice field", () => {
		const read = pickValue(empty, "status", "Read");
		const [chip] = filterChips(read, catalog);
		expect(chip && verbMenu(chip)).toEqual([]);
	});
});

describe("a page's place", () => {
	it("is no chip on a tag's own page, and Clear keeps it", () => {
		const tagPage: FilterState = {
			route: { tags: [1, 2], scope: "tags" },
			view: NO_VIEW_FILTER_STATE,
		};
		expect(sentences(tagPage)).toEqual(["Tag | is | Science fiction"]);
		expect(clearFilters(tagPage).route).toEqual({ tags: [1], scope: "tags" });
	});

	it("is no chip on an author's page", () => {
		const authorPage: FilterState = {
			route: { authors: ["a1"], scope: "authors" },
			view: NO_VIEW_FILTER_STATE,
		};
		expect(sentences(authorPage)).toEqual([]);
	});

	it("is a chip when All Books is filtered by an author", () => {
		const filtered: FilterState = {
			route: { authors: ["a1"] },
			view: NO_VIEW_FILTER_STATE,
		};
		expect(sentences(filtered)).toHaveLength(1);
		expect(clearFilters(filtered).route).toEqual({});
	});
});

describe("a second value ticked", () => {
	it("joins the first by any of, as Linear's filters do", () => {
		const one = pickValue(empty, "tags", 1);
		expect(sentences(one)).toEqual(["Tag | is | Fantasy"]);
		const two = pickValue(one, "tags", 2);
		expect(two.route).toEqual({ tags: [1, 2], anyOf: ["tags"] });
		// A third keeps whatever the chip's operator says.
		const all = setVerb(two, "tags", POLARITY.include, VERB.allOf);
		expect(pickValue(all, "tags", 3).route).toEqual({ tags: [1, 2, 3] });
	});

	it("leaves a place's field all of: its books all have the place", () => {
		const page: FilterState = {
			route: { authors: ["a1"], scope: "authors" },
			view: NO_VIEW_FILTER_STATE,
		};
		const two = pickValue(page, "authors", "a2");
		expect(two.route.authors).toEqual(["a1", "a2"]);
		expect(two.route.anyOf ?? []).toEqual([]);
	});
});

describe("a layer's filters, about no place", () => {
	const layer: FilterState = { ...empty, placeless: true };

	it("makes a chip of the first author, as of any value", () => {
		const author = pickValue(layer, "authors", "a1");
		expect(sentences(author)).toEqual(["Author | is | Ursula K. Le Guin"]);
		expect(sentences(pickValue(empty, "authors", "a1"))).toEqual([
			"Author | is | Ursula K. Le Guin",
		]);
		expect(removeChip(author, "authors", POLARITY.include).route).toEqual({});
	});

	it("clears every filter, and stays about no place", () => {
		const cleared = clearFilters(pickValue(layer, "authors", "a1"));
		expect(cleared.route).toEqual({});
		expect(cleared.placeless).toBe(true);
	});
});

describe("under a shelf's own rules", () => {
	const rules = addValue(empty, "tags", 2);

	it("doesn't offer the rules' values again while typing", () => {
		const rows = filterMenuRows("sci", catalog, ["tags"], empty, { rules });
		expect(rows.filter((row) => row.kind === "value")).toEqual([]);
		const fantasy = filterMenuRows("fan", catalog, ["tags"], empty, { rules });
		expect(fantasy.map((row) => row.label)).toEqual(["Fantasy"]);
	});

	it("doesn't list them in a field's picker", () => {
		const rows = pickerRows({
			field: "tags",
			polarity: "include",
			entries: catalog.tags,
			catalog,
			state: empty,
			rules,
			query: "",
			pinned: [],
		});
		expect(rows.rest.map((row) => row.label)).toEqual([
			"Fantasy",
			"Classic",
			"Romance",
		]);
	});

	it("keeps a value added with ⌘ in place, ticked", () => {
		const state = addValue(empty, "tags", 1);
		expect(
			filterMenuRows("fan", catalog, ["tags"], state).map((row) => row.label),
		).toEqual([]);
		const kept = filterMenuRows("fan", catalog, ["tags"], state, {
			kept: ["tags:1"],
		});
		expect(kept.map((row) => [row.label, row.on])).toEqual([["Fantasy", true]]);
	});
});
