import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import {
	bookOptionLabel,
	bookSeriesText,
	formatAddedDate,
	listRowByline,
} from "./book-text";

const book = (overrides: Partial<LibraryBook> = {}): LibraryBook => ({
	id: "1",
	uuid: null,
	title: "Dune Messiah",
	author_list: [],
	tag_list: [],
	sortable_title: null,
	file_list: [],
	cover_image: null,
	identifier_list: [],
	description: null,
	is_read: false,
	series: null,
	series_index: null,
	language_list: [],
	added_at: "2025-03-12T10:00:00Z",
	...overrides,
});

const herbert = {
	id: "a",
	name: "Frank Herbert",
	sortable_name: "Herbert, Frank",
	book_count: 1,
};

describe("bookOptionLabel", () => {
	it("names the title and authors", () => {
		expect(bookOptionLabel(book({ author_list: [herbert] }))).toBe(
			"Dune Messiah, Frank Herbert",
		);
	});

	it("is the title alone without authors", () => {
		expect(bookOptionLabel(book())).toBe("Dune Messiah");
	});

	it("says a finished book is finished", () => {
		expect(bookOptionLabel(book({ is_read: true }))).toBe(
			"Dune Messiah, finished",
		);
	});
});

describe("listRowByline", () => {
	const dune = book({
		author_list: [herbert],
		series: "Dune",
		series_index: 2,
	});

	it("joins the authors and the series", () => {
		expect(listRowByline(dune, true)).toBe("Frank Herbert · Dune, book 2");
	});

	it("leaves the series out where there's no room", () => {
		expect(listRowByline(dune, false)).toBe("Frank Herbert");
	});

	it("leaves out what the book lacks", () => {
		expect(listRowByline(book({ series: "Dune" }), true)).toBe("Dune");
		expect(listRowByline(book(), true)).toBe("");
	});
});

describe("bookSeriesText", () => {
	it("is null outside a series", () => {
		expect(bookSeriesText(book())).toBeNull();
	});
});

describe("formatAddedDate", () => {
	it("is null for an unreadable date", () => {
		expect(formatAddedDate("not a date")).toBeNull();
	});

	it("names the year", () => {
		expect(formatAddedDate("2025-03-12T10:00:00Z")).toContain("2025");
	});
});
