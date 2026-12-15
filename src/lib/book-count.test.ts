import { describe, expect, it } from "vitest";
import { booksTitle, formatCount, pluralize } from "./book-count";

const grouped = (count: number) => count.toLocaleString();

describe("pluralize", () => {
	it("uses the singular for exactly one", () => {
		expect(pluralize(1, "book")).toBe("1 book");
	});

	it("uses the plural for zero and many, grouped the reader’s way", () => {
		expect(pluralize(0, "book")).toBe("0 books");
		expect(pluralize(2, "book")).toBe("2 books");
		expect(pluralize(1204, "book")).toBe(`${grouped(1204)} books`);
	});

	it("takes an irregular plural", () => {
		expect(pluralize(3, "series", "series")).toBe("3 series");
	});
});

describe("booksTitle", () => {
	it("reads as a title-case noun", () => {
		expect(booksTitle(1)).toBe("Book");
		expect(booksTitle(2)).toBe("2 Books");
		expect(booksTitle(1500)).toBe(`${grouped(1500)} Books`);
	});
});

describe("formatCount", () => {
	it("groups digits in the reader’s locale", () => {
		expect(formatCount(1234567)).toBe(grouped(1234567));
	});
});
