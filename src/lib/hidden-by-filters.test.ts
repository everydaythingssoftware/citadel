import { describe, expect, it } from "vitest";
import {
	allHiddenHint,
	clearHiddenLabel,
	HIDDEN_BY,
	HIDDEN_FROM,
	hiddenBy,
	hiddenByFilters,
	hiddenLine,
} from "@/lib/hidden-by-filters";

describe("hiddenByFilters", () => {
	it("counts the books filters hide from the page", () => {
		expect(hiddenByFilters({ shown: 7, baseline: 12, filtering: true })).toBe(
			5,
		);
	});

	it("says nothing without filters, or before both counts are in", () => {
		expect(hiddenByFilters({ shown: 7, baseline: 12, filtering: false })).toBe(
			0,
		);
		expect(
			hiddenByFilters({ shown: null, baseline: 12, filtering: true }),
		).toBe(0);
		expect(hiddenByFilters({ shown: 7, baseline: null, filtering: true })).toBe(
			0,
		);
	});

	it("never goes below none (books added by hand can outnumber)", () => {
		expect(hiddenByFilters({ shown: 9, baseline: 7, filtering: true })).toBe(0);
	});
});

describe("hiddenLine", () => {
	it("counts the books hidden under the ones that show", () => {
		expect(hiddenLine(5)).toBe("5 more books are hidden by filters.");
		expect(hiddenLine(1)).toBe("1 more book is hidden by filters.");
		expect(hiddenLine(1204)).toBe("1,204 more books are hidden by filters.");
	});

	it("names search when a search hides them, alone or with filters", () => {
		expect(hiddenLine(53, HIDDEN_BY.search)).toBe(
			"53 more books are hidden by search.",
		);
		expect(hiddenLine(1, HIDDEN_BY.search)).toBe(
			"1 more book is hidden by search.",
		);
		expect(hiddenLine(5, HIDDEN_BY.searchAndFilters)).toBe(
			"5 more books are hidden by search and filters.",
		);
	});
});

describe("hiddenBy and its button", () => {
	it("tells search, filters and both apart", () => {
		expect(hiddenBy({ searching: true, filtering: false })).toBe(
			HIDDEN_BY.search,
		);
		expect(hiddenBy({ searching: false, filtering: true })).toBe(
			HIDDEN_BY.filters,
		);
		expect(hiddenBy({ searching: true, filtering: true })).toBe(
			HIDDEN_BY.searchAndFilters,
		);
	});

	it("names what the button clears", () => {
		expect(clearHiddenLabel(HIDDEN_BY.search)).toBe("Clear search");
		expect(clearHiddenLabel(HIDDEN_BY.filters)).toBe("Clear filters");
		expect(clearHiddenLabel(HIDDEN_BY.searchAndFilters)).toBe(
			"Clear search and filters",
		);
	});
});

describe("allHiddenHint", () => {
	it("says the count plainly, and where the books are", () => {
		expect(allHiddenHint(44, HIDDEN_FROM.library)).toBe(
			"All 44 books in the library are hidden.",
		);
		expect(allHiddenHint(12, HIDDEN_FROM.shelf)).toBe(
			"All 12 books on this shelf are hidden.",
		);
		expect(allHiddenHint(1204, HIDDEN_FROM.place)).toBe(
			"All 1,204 books here are hidden.",
		);
	});

	it("reads naturally for one or two books", () => {
		expect(allHiddenHint(1, HIDDEN_FROM.shelf)).toBe(
			"The one book on this shelf is hidden.",
		);
		expect(allHiddenHint(2, HIDDEN_FROM.library)).toBe(
			"Both books in the library are hidden.",
		);
	});

	it("still says what happened before the count is in", () => {
		expect(allHiddenHint(0, HIDDEN_FROM.place)).toBe(
			"Every book here is hidden.",
		);
	});

	it("says none match when the top-level match is any", () => {
		expect(allHiddenHint(44, HIDDEN_FROM.library, "any")).toBe(
			"None of the 44 books in the library matches any of these filters.",
		);
		expect(allHiddenHint(12, HIDDEN_FROM.shelf, "any")).toBe(
			"None of the 12 books on this shelf matches any of these filters.",
		);
		expect(allHiddenHint(1204, HIDDEN_FROM.place, "any")).toBe(
			"None of the 1,204 books here matches any of these filters.",
		);
		expect(allHiddenHint(1, HIDDEN_FROM.shelf, "any")).toBe(
			"The one book on this shelf matches none of these filters.",
		);
		expect(allHiddenHint(0, HIDDEN_FROM.place, "any")).toBe(
			"No book here matches any of these filters.",
		);
	});

	it("never names filters, which the button beside it already does", () => {
		for (const from of Object.values(HIDDEN_FROM))
			expect(allHiddenHint(9, from)).not.toMatch(/filter/i);
	});
});
