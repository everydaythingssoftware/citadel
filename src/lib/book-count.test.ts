import { describe, expect, it } from "vitest";
import { booksTitle, findRowCount, formatCount, pluralize } from "./book-count";

describe("pluralize", () => {
	it("uses the singular for exactly one", () => {
		expect(pluralize(1, "book")).toBe("1 book");
	});

	it("uses the plural for zero and many, with thousands separators", () => {
		expect(pluralize(0, "book")).toBe("0 books");
		expect(pluralize(2, "book")).toBe("2 books");
		expect(pluralize(1204, "book")).toBe("1,204 books");
	});

	it("takes an irregular plural", () => {
		expect(pluralize(3, "series", "series")).toBe("3 series");
	});
});

describe("booksTitle", () => {
	it("reads as a title-case noun", () => {
		expect(booksTitle(1)).toBe("Book");
		expect(booksTitle(2)).toBe("2 Books");
		expect(booksTitle(1500)).toBe("1,500 Books");
	});
});

describe("formatCount", () => {
	it("groups thousands", () => {
		expect(formatCount(1234567)).toBe("1,234,567");
	});
});

describe("findRowCount", () => {
	const base = {
		loading: false,
		total: 8,
		of: 60,
		narrowed: true,
		selectedCount: 0,
	};

	it("shows the narrowed share of the place", () => {
		expect(findRowCount(base)).toBe("8 of 60");
		expect(findRowCount({ ...base, total: 1, of: 1204 })).toBe("1 of 1,204");
	});

	it("says nothing when nothing narrows the page", () => {
		expect(findRowCount({ ...base, narrowed: false })).toBeNull();
	});

	it("says nothing while loading", () => {
		expect(findRowCount({ ...base, loading: true })).toBeNull();
		expect(findRowCount({ ...base, total: null })).toBeNull();
	});

	it("counts books alone when the place's size is unknown", () => {
		expect(findRowCount({ ...base, of: null })).toBe("8 books");
		expect(findRowCount({ ...base, total: 1, of: null })).toBe("1 book");
	});

	it("shows a selection over everything else", () => {
		expect(findRowCount({ ...base, selectedCount: 3 })).toBe("3 selected");
		expect(
			findRowCount({ ...base, narrowed: false, selectedCount: 1204 }),
		).toBe("1,204 selected");
	});

	it("doesn't count one book as a selection", () => {
		expect(
			findRowCount({ ...base, narrowed: false, selectedCount: 1 }),
		).toBeNull();
	});
});
