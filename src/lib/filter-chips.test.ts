import { describe, expect, it } from "vitest";
import type { LibraryBookFacets } from "@/bindings";
import {
	activeFilterNames,
	type ActiveFilters,
	filterSections,
	filtersOn,
	filterKey,
	filterOfKey,
	findRowChips,
	quickFilters,
	rankFilters,
	turnsOn,
} from "./filter-chips";

const facets: LibraryBookFacets = {
	total: 120,
	has_read_column: true,
	read: 40,
	unread: 80,
	first_in_series: 12,
	in_series: 30,
	standalone: 90,
	languages: [
		{ value: "eng", count: 100 },
		{ value: "fra", count: 18 },
		{ value: "deu", count: 2 },
	],
	formats: [
		{ value: "EPUB", count: 110 },
		{ value: "PDF", count: 20 },
	],
	tags: [
		{ id: 1, name: "Fantasy", count: 30 },
		{ id: 2, name: "Poetry", count: 4 },
	],
	authors: [],
};

const nothing: ActiveFilters = {
	hideRead: false,
	readState: null,
	sequence: null,
	languages: [],
	formats: [],
	tagIds: [],
};

const read = (options: ReturnType<typeof findRowChips>) =>
	options.map(
		(option) => `${option.label}${option.on ? " ✓" : ` ${option.count}`}`,
	);

describe("find row chips", () => {
	it("offers Unread and the second language, with counts", () => {
		expect(read(findRowChips(facets, nothing))).toEqual([
			"Unread 80",
			"French 18",
		]);
	});

	it("keeps the quick chips in place, then the other filters that are on", () => {
		expect(
			read(
				findRowChips(facets, {
					...nothing,
					hideRead: true,
					sequence: "FirstInSeries",
					languages: ["deu"],
				}),
			),
		).toEqual(["Unread ✓", "French 18", "Start of a series ✓", "German ✓"]);
	});

	it("shows a quick chip that is on in its own place", () => {
		expect(
			read(findRowChips(facets, { ...nothing, languages: ["fra"] })),
		).toEqual(["Unread 80", "French ✓"]);
	});

	it("keeps the place's quick language while a search narrows it away", () => {
		const searched = { ...facets, languages: [{ value: "eng", count: 3 }] };
		expect(
			read(
				findRowChips(searched, nothing, [
					{ kind: "unread" },
					{ kind: "language", value: "fra" },
				]),
			),
		).toEqual(["Unread 80", "French 0"]);
	});

	it("offers no language chip for a stray book or two", () => {
		const few = {
			...facets,
			total: 300,
			languages: [
				{ value: "eng", count: 290 },
				{ value: "spa", count: 1 },
			],
		};
		expect(read(findRowChips(few, nothing))).toEqual(["Unread 80"]);
		expect(read(findRowChips(few, { ...nothing, languages: ["spa"] }))).toEqual(
			["Unread 80", "Spanish ✓"],
		);
	});

	it("offers no language chip for a library in one language", () => {
		expect(
			read(
				findRowChips(
					{ ...facets, languages: [{ value: "eng", count: 120 }] },
					nothing,
				),
			),
		).toEqual(["Unread 80"]);
	});
});

describe("most used filter", () => {
	it("names each filter so it can be counted and found again", () => {
		for (const toggle of [
			{ kind: "read" },
			{ kind: "sequence", value: "FirstInSeries" },
			{ kind: "language", value: "fra" },
			{ kind: "format", value: "PDF" },
			{ kind: "tag", id: 12 },
		] as const)
			expect(filterOfKey(filterKey(toggle))).toEqual(toggle);
		expect(filterOfKey("sequence:Sometimes")).toBeNull();
		expect(filterOfKey("tag:x")).toBeNull();
		expect(filterOfKey("colour:red")).toBeNull();
	});

	it("ranks filters by use, most first, Unread among them", () => {
		expect(
			rankFilters({ unread: 5, "tag:1": 3, "format:PDF": 7, read: 3, fra: 0 }),
		).toEqual(["format:PDF", "unread", "read", "tag:1"]);
	});

	it("picks the two most used filters that have books here", () => {
		expect(quickFilters(["tag:9", "tag:1", "read", "unread"], facets)).toEqual([
			{ kind: "tag", id: 1 },
			{ kind: "read" },
		]);
	});

	it("fills in with Unread and the second language without history", () => {
		expect(quickFilters([], facets)).toEqual([
			{ kind: "unread" },
			{ kind: "language", value: "fra" },
		]);
		expect(quickFilters(["tag:9", "format:PDF"], facets)).toEqual([
			{ kind: "format", value: "PDF" },
			{ kind: "unread" },
		]);
		expect(quickFilters(["language:fra"], facets)).toEqual([
			{ kind: "language", value: "fra" },
			{ kind: "unread" },
		]);
	});

	it("leaves where-in-a-series out on a series' page", () => {
		expect(
			quickFilters(["sequence:FirstInSeries", "read"], facets, true),
		).toEqual([{ kind: "read" }, { kind: "unread" }]);
		expect(
			filterSections(facets, nothing, true).map((section) => section.heading),
		).not.toContain("Series");
		expect(
			filterSections(
				facets,
				{ ...nothing, sequence: "FirstInSeries" },
				true,
			).map((section) => section.heading),
		).toContain("Series");
	});

	it("shows Unread among the filters that are on when it is not quick", () => {
		expect(
			read(
				findRowChips(facets, { ...nothing, hideRead: true }, [
					{ kind: "tag", id: 1 },
				]),
			),
		).toEqual(["Fantasy 30", "Unread ✓"]);
	});

	it("shows a tag chip once, in the quick chip's place", () => {
		expect(
			read(
				findRowChips(facets, { ...nothing, tagIds: [1] }, [
					{ kind: "unread" },
					{ kind: "tag", id: 1 },
				]),
			),
		).toEqual(["Unread 80", "Fantasy ✓"]);
	});

	it("shows the quick filter once while it is on", () => {
		expect(
			read(
				findRowChips(facets, { ...nothing, formats: ["PDF"] }, [
					{ kind: "unread" },
					{ kind: "format", value: "PDF" },
				]),
			),
		).toEqual(["Unread 80", "PDF ✓"]);
	});

	it("tells turning a filter on from turning it off", () => {
		expect(turnsOn({ kind: "format", value: "PDF" }, nothing)).toBe(true);
		expect(
			turnsOn(
				{ kind: "format", value: "PDF" },
				{ ...nothing, formats: ["PDF"] },
			),
		).toBe(false);
		expect(turnsOn({ kind: "tag", id: 1 }, { ...nothing, tagIds: [1] })).toBe(
			false,
		);
	});
});

describe("filter sections", () => {
	it("lists each dimension with its counts", () => {
		const sections = filterSections(facets, { ...nothing, tagIds: [2] });
		expect(sections.map((section) => section.heading)).toEqual([
			"Read",
			"Series",
			"Language",
		]);
	});

	it("drops a section with only one choice and nothing on", () => {
		const sections = filterSections(
			{ ...facets, languages: [{ value: "eng", count: 120 }] },
			nothing,
		);
		expect(sections.map((section) => section.heading)).not.toContain(
			"Language",
		);
	});

	it("keeps several values of one kind on at once", () => {
		const both = { ...nothing, languages: ["fra", "deu"], tagIds: [1, 2] };
		expect(filtersOn(both)).toBe(4);
		expect(turnsOn({ kind: "tag", id: 1 }, both)).toBe(false);
		expect(turnsOn({ kind: "language", value: "eng" }, both)).toBe(true);
	});

	it("counts the filters that are on", () => {
		expect(filtersOn({ ...nothing, hideRead: true, tagIds: [3] })).toBe(2);
	});
});

describe("activeFilterNames", () => {
	it("names every filter that is on", () => {
		expect(
			activeFilterNames({ ...nothing, hideRead: true, languages: ["fra"] }),
		).toEqual(["Unread", "French"]);
		expect(activeFilterNames(nothing)).toEqual([]);
	});
});
