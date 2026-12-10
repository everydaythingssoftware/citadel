import { describe, expect, it } from "vitest";
import type { LibraryBookFacets } from "@/bindings";
import {
	activeFilterNames,
	type ActiveFilters,
	filterSections,
	filtersOn,
	findRowChips,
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
	language: null,
	format: null,
	tagId: null,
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
					language: "deu",
				}),
			),
		).toEqual(["Unread ✓", "French 18", "Start of a series ✓", "German ✓"]);
	});

	it("shows a quick chip that is on in its own place", () => {
		expect(read(findRowChips(facets, { ...nothing, language: "fra" }))).toEqual(
			["Unread 80", "French ✓"],
		);
	});

	it("keeps the place's quick language while a search narrows it away", () => {
		const searched = { ...facets, languages: [{ value: "eng", count: 3 }] };
		expect(read(findRowChips(searched, nothing, "fra"))).toEqual([
			"Unread 80",
			"French 0",
		]);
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
		expect(read(findRowChips(few, { ...nothing, language: "spa" }))).toEqual([
			"Unread 80",
			"Spanish ✓",
		]);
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

describe("filter sections", () => {
	it("lists each dimension with its counts", () => {
		const sections = filterSections(facets, { ...nothing, tagId: 2 });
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

	it("counts the filters that are on", () => {
		expect(filtersOn({ ...nothing, hideRead: true, tagId: 3 })).toBe(2);
	});
});

describe("activeFilterNames", () => {
	it("names every filter that is on", () => {
		expect(
			activeFilterNames({ ...nothing, hideRead: true, language: "fra" }),
		).toEqual(["Unread", "French"]);
		expect(activeFilterNames(nothing)).toEqual([]);
	});
});
