import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import {
	type SeriesSlot,
	seriesShelves,
	slotsWithGaps,
} from "./series-shelves";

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

const read = (slots: SeriesSlot[]) =>
	slots.map((slot) =>
		slot.kind === "gap"
			? `gap ${slot.number}`
			: `${slot.number} ${slot.book.title}`,
	);

describe("series shelves", () => {
	it("fills each missing whole number up to the highest", () => {
		const slots = slotsWithGaps([
			book("A", "S", 1),
			book("B", "S", 2),
			book("D", "S", 4),
			book("F", "S", 6),
		]);
		expect(read(slots)).toEqual(["1 A", "2 B", "gap 3", "4 D", "gap 5", "6 F"]);
	});

	it("adds no gap for a novella numbered between books", () => {
		const slots = slotsWithGaps([
			book("A", "S", 1),
			book("A½", "S", 1.5),
			book("B", "S", 2),
		]);
		expect(read(slots)).toEqual(["1 A", "1.5 A½", "2 B"]);
	});

	it("starts gaps at 1", () => {
		expect(read(slotsWithGaps([book("C", "S", 3)]))).toEqual([
			"gap 1",
			"gap 2",
			"3 C",
		]);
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

describe("series shelves while filtered", () => {
	it("shows no gaps, since filtered-out books only look missing", () => {
		const [shelf] = seriesShelves([book("C", "S", 3)], false);
		expect(shelf?.slots.map((slot) => slot.kind)).toEqual(["book"]);
	});
});
