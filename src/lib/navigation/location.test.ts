import { describe, expect, it } from "vitest";
import {
	goTo,
	headingFor,
	type LocationNames,
	locationTokens,
	searchSuggestions,
	toggleValue,
	widen,
	withoutValue,
} from "./location";

const names: LocationNames = {
	authors: [
		{
			id: "a1",
			name: "Ursula K. Le Guin",
			sortable_name: "Le Guin, Ursula K.",
			book_count: 23,
		},
		{
			id: "a2",
			name: "Terry Pratchett",
			sortable_name: "Pratchett, Terry",
			book_count: 37,
		},
	],
	series: [{ id: 7, name: "Earthsea", book_count: 6 }],
	tags: [{ id: 3, name: "Fantasy", book_count: 86 }],
	publishers: [{ id: 9, name: "Gollancz", book_count: 12 }],
};

describe("widen", () => {
	it("drops the place and keeps the other values", () => {
		expect(widen({ authors: ["a1"], tags: [3], publishers: [9] })).toEqual({
			tags: [3],
			publishers: [9],
		});
	});

	it("makes the next author the place", () => {
		expect(widen({ authors: ["a1", "a2"] })).toEqual({ authors: ["a2"] });
	});
});

describe("withoutValue", () => {
	it("removes only that value", () => {
		expect(
			withoutValue(
				{ series: [7], tags: [3, 4], publishers: [9] },
				{ kind: "tags", id: 3 },
			),
		).toEqual({ series: [7], tags: [4], publishers: [9] });
	});
});

describe("goTo", () => {
	it("adds to what the view shows, keeping every other value", () => {
		expect(
			goTo(
				{ authors: ["a2"], tags: [3], publishers: [9] },
				{ kind: "series", id: 7 },
			),
		).toEqual({ authors: ["a2"], series: [7], tags: [3], publishers: [9] });
		expect(goTo({ tags: [3] }, { kind: "tags", id: 4 })).toEqual({
			tags: [3, 4],
		});
	});
});

describe("toggleValue", () => {
	it("turns a value on, and off again", () => {
		const on = toggleValue({ tags: [3] }, { kind: "tags", id: 4 });
		expect(on).toEqual({ tags: [3, 4] });
		expect(toggleValue(on, { kind: "tags", id: 3 })).toEqual({ tags: [4] });
	});
});

describe("locationTokens", () => {
	it("puts the place first, then one token per other value", () => {
		const tokens = locationTokens({ authors: ["a1", "a2"], tags: [3] }, names);
		expect(tokens.map((token) => token.label)).toEqual([
			"Ursula K. Le Guin",
			"Author is Terry Pratchett",
			"Tag is Fantasy",
		]);
		expect(tokens[0]?.without).toEqual({ authors: ["a2"], tags: [3] });
		expect(tokens[2]?.without).toEqual({ authors: ["a1", "a2"] });
	});
});

describe("headingFor", () => {
	it("names an author's page and links up to Authors", () => {
		const heading = headingFor("/", { authors: ["a1"] }, names);
		expect(heading.title).toBe("Ursula K. Le Guin");
		expect(heading.section).toBe("authors");
		expect(heading.parent).toEqual({
			isSome: true,
			value: { label: "Authors", path: "/authors" },
		});
	});

	it("calls a filtered All Books All Books", () => {
		const heading = headingFor("/", { tags: [3] }, names);
		expect(heading.title).toBe("All Books");
		expect(heading.parent.isSome).toBe(false);
	});

	it("names a list section", () => {
		expect(headingFor("/series", {}, names).title).toBe("Series");
	});
});

describe("searchSuggestions", () => {
	it("groups what it finds by kind, with book counts", () => {
		const groups = searchSuggestions("earth", {}, names);
		expect(groups.map((group) => group.heading)).toEqual(["Series"]);
		expect(groups[0]?.items[0]).toMatchObject({
			label: "Earthsea",
			detail: "6",
		});
		expect(searchSuggestions("fant", {}, names)).toMatchObject([
			{ heading: "Tags", items: [{ label: "Fantasy", detail: "86" }] },
		]);
	});

	it("leaves out where the view already is", () => {
		expect(searchSuggestions("le guin", { authors: ["a1"] }, names)).toEqual(
			[],
		);
	});

	it("offers the tags on the books shown when empty", () => {
		const viewTags = [
			{ id: 3, name: "Fantasy", count: 12 },
			{ id: 4, name: "Fiction", count: 9 },
		];
		expect(searchSuggestions("", {}, names, viewTags)).toMatchObject([
			{
				heading: "Tags on these books",
				items: [
					{ label: "Fantasy", detail: "12" },
					{ label: "Fiction", detail: "9" },
				],
			},
		]);
		expect(
			searchSuggestions(" ", { tags: [3] }, names, viewTags)[0]?.items.map(
				(item) => item.label,
			),
		).toEqual(["Fiction"]);
		expect(searchSuggestions("", {}, names)).toEqual([]);
	});

	it("offers only the place's own tags within an author or series", () => {
		const viewTags = [{ id: 5, name: "Fantasy - Epic", count: 2 }];
		expect(
			searchSuggestions("fant", { authors: ["a2"] }, names, viewTags),
		).toMatchObject([
			{ heading: "Tags", items: [{ label: "Fantasy - Epic", detail: "2" }] },
		]);
		expect(searchSuggestions("epic", { series: [7] }, names, [])).toEqual([]);
	});
});
