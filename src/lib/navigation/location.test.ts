import { describe, expect, it } from "vitest";
import { type FilterExpression, condition } from "@/lib/filter-expression";
import {
	addSuggestionToExpression,
	goTo,
	headingFor,
	type LocationNames,
	searchSuggestions,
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

describe("headingFor", () => {
	it("names an author's page and links up to Authors", () => {
		const heading = headingFor(
			"/authors/a1",
			{ authors: ["a1"], scope: "authors" },
			names,
		);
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
		expect(headingFor("/", { authors: ["a1"] }, names)).toMatchObject({
			title: "All Books",
			section: "allBooks",
		});
	});

	it("names a list section", () => {
		expect(headingFor("/series", {}, names).title).toBe("Series");
	});
});

describe("searchSuggestions", () => {
	it("groups what it finds by kind", () => {
		const groups = searchSuggestions("earth", {}, names);
		expect(groups.map((group) => group.heading)).toEqual(["Series"]);
		expect(groups[0]?.items[0]).toMatchObject({
			label: "Earthsea",
		});
		expect(searchSuggestions("fant", {}, names)).toMatchObject([
			{ heading: "Tags", items: [{ label: "Fantasy" }] },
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
				items: [{ label: "Fantasy" }, { label: "Fiction" }],
			},
		]);
		expect(
			searchSuggestions(" ", { tags: [3] }, names, viewTags)[0]?.items.map(
				(item) => item.label,
			),
		).toEqual(["Fiction"]);
		expect(searchSuggestions("", {}, names)).toEqual([]);
	});

	it("offers Unread and Read status filters by name", () => {
		expect(searchSuggestions("unread", {}, names)).toMatchObject([
			{
				heading: "Status",
				items: [
					{
						label: "Unread",
						destination: { kind: "status", value: "Unread" },
					},
				],
			},
		]);
		expect(
			searchSuggestions("read", {}, names)
				.find((group) => group.heading === "Status")
				?.items.map((item) => item.label),
		).toEqual(["Read", "Unread"]);
	});

	it("leaves out the active status", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [condition("status", "is", ["Unread"])],
		};
		expect(
			searchSuggestions("unread", {}, names, [], expression).map(
				(group) => group.heading,
			),
		).toEqual([]);
	});

	it("offers only the place's own tags within an author or series", () => {
		const viewTags = [{ id: 5, name: "Fantasy - Epic", count: 2 }];
		expect(
			searchSuggestions(
				"fant",
				{ authors: ["a2"], scope: "authors" },
				names,
				viewTags,
			),
		).toMatchObject([
			{ heading: "Tags", items: [{ label: "Fantasy - Epic" }] },
		]);
		expect(
			searchSuggestions("epic", { series: [7], scope: "series" }, names, []),
		).toEqual([]);
	});
});

describe("addSuggestionToExpression", () => {
	it("adds a tag from Find while a grouped expression is active, keeping every condition", () => {
		const group = {
			kind: "group" as const,
			match: "any" as const,
			items: [condition("authors", "is", ["a1"]), condition("tags", "is", [1])],
		};
		const status = condition("status", "is", ["Unread"]);
		const tags = condition("tags", "is", [2]);
		const expression: FilterExpression = {
			match: "all",
			items: [group, status, tags],
		};
		expect(
			addSuggestionToExpression(expression, { kind: "tags", id: 3 }),
		).toEqual({
			match: "all",
			items: [group, status, condition("tags", "anyOf", [2, 3])],
		});
	});

	it("appends a new tag condition at the top when none is there", () => {
		const group = {
			kind: "group" as const,
			match: "any" as const,
			items: [condition("tags", "is", [1])],
		};
		const status = condition("status", "is", ["Unread"]);
		const expression: FilterExpression = {
			match: "all",
			items: [group, status],
		};
		expect(
			addSuggestionToExpression(expression, { kind: "tags", id: 3 }),
		).toEqual({
			match: "all",
			items: [group, status, condition("tags", "is", [3])],
		});
	});
});
