import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import { seriesAuthors, seriesNumber, seriesShelves } from "./series-shelves";

const book = (
	title: string,
	series: string | null = null,
	series_index: number | null = null,
): LibraryBook =>
	({
		id: title,
		uuid: null,
		title,
		author_list: [],
		tag_list: [],
		sortable_title: title,
		file_list: [],
		cover_image: null,
		identifier_list: [],
		description: null,
		is_read: false,
		series,
		series_index,
		language_list: [],
		added_at: null,
	}) as unknown as LibraryBook;

describe("series shelves", () => {
	it("orders a series by number, a novella between its neighbours", () => {
		const [shelf] = seriesShelves([
			book("B", "S", 2),
			book("A½", "S", 1.5),
			book("A", "S", 1),
		]);
		expect(shelf?.books.map((b) => b.title)).toEqual(["A", "A½", "B"]);
	});

	it("reads a book's number as written", () => {
		expect(seriesNumber(3)).toBe("3");
		expect(seriesNumber(2.5)).toBe("2.5");
		expect(seriesNumber(null)).toBeNull();
	});

	it("groups an author's books by series, then the rest by title", () => {
		const shelves = seriesShelves([
			book("Z standalone"),
			book("Tehanu", "Earthsea", 4),
			book("A Wizard", "Earthsea", 1),
			book("Rocannon", "Hainish", 1),
			book("A standalone"),
		]);
		expect(
			shelves.map((shelf) => [shelf.series, shelf.books.map((b) => b.title)]),
		).toEqual([
			["Earthsea", ["A Wizard", "Tehanu"]],
			["Hainish", ["Rocannon"]],
			[null, ["A standalone", "Z standalone"]],
		]);
	});
});

describe("series authors", () => {
	const by = (title: string, ...names: string[]): LibraryBook =>
		({
			...book(title, "S", 1),
			author_list: names.map((name) => ({ id: name, name })),
		}) as unknown as LibraryBook;

	it("names each author once, the one with most books first", () => {
		expect(
			seriesAuthors([by("A", "Le Guin"), by("B", "Vess", "Le Guin")]).map(
				(author) => author.name,
			),
		).toEqual(["Le Guin", "Vess"]);
	});
});
