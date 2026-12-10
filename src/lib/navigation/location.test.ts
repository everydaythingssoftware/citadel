import { describe, expect, it } from "vitest";
import {
	goTo,
	headingFor,
	type LocationNames,
	locationTokens,
	searchSuggestions,
	widen,
	withoutFilter,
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
	it("drops the place and keeps the filters", () => {
		expect(widen({ author_id: "a1", tag_id: 3, publisher_id: 9 })).toEqual({
			tag_id: 3,
			publisher_id: 9,
		});
	});
});

describe("withoutFilter", () => {
	it("removes only that filter", () => {
		expect(
			withoutFilter({ series_id: 7, tag_id: 3, publisher_id: 9 }, "tag"),
		).toEqual({ series_id: 7, publisher_id: 9 });
	});
});

describe("goTo", () => {
	it("replaces the place, filters and all", () => {
		expect(
			goTo(
				{ author_id: "a2", tag_id: 3, publisher_id: 9 },
				{ kind: "place", place: { kind: "series", id: 7 } },
			),
		).toEqual({ series_id: 7 });
	});

	it("adds a filter to the place", () => {
		expect(
			goTo({ author_id: "a1" }, { kind: "filter", filter: "tag", id: 3 }),
		).toEqual({ author_id: "a1", tag_id: 3 });
	});
});

describe("locationTokens", () => {
	it("puts the place first and removing it widens", () => {
		const tokens = locationTokens({ author_id: "a1", tag_id: 3 }, names);
		expect(tokens.map((token) => token.label)).toEqual([
			"Ursula K. Le Guin",
			"Tag is Fantasy",
		]);
		expect(tokens[0]?.without).toEqual({ tag_id: 3 });
		expect(tokens[1]?.without).toEqual({ author_id: "a1" });
	});
});

describe("headingFor", () => {
	it("names an author's page and links up to Authors", () => {
		const heading = headingFor("/", { author_id: "a1" }, names);
		expect(heading.title).toBe("Ursula K. Le Guin");
		expect(heading.section).toBe("authors");
		expect(heading.parent).toEqual({
			isSome: true,
			value: { label: "Authors", path: "/authors" },
		});
	});

	it("calls a filtered All Books All Books", () => {
		const heading = headingFor("/", { tag_id: 3 }, names);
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
		expect(searchSuggestions("le guin", { author_id: "a1" }, names)).toEqual(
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
			searchSuggestions(" ", { tag_id: 3 }, names, viewTags)[0]?.items.map(
				(item) => item.label,
			),
		).toEqual(["Fiction"]);
		expect(searchSuggestions("", {}, names)).toEqual([]);
	});

	it("offers only the place's own tags within an author or series", () => {
		const viewTags = [{ id: 5, name: "Fantasy - Epic", count: 2 }];
		expect(
			searchSuggestions("fant", { author_id: "a2" }, names, viewTags),
		).toMatchObject([
			{ heading: "Tags", items: [{ label: "Fantasy - Epic", detail: "2" }] },
		]);
		expect(
			searchSuggestions("goll", { series_id: 7 }, names, viewTags),
		).toEqual([]);
	});
});
