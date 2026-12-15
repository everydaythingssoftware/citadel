import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import {
	bookUpdateFor,
	bulkEditChanges,
	bulkUpdates,
	CLEAR,
	NO_BULK_EDIT,
	tagsOfBooks,
} from "./bulk-edit";

const book = (
	id: string,
	tags: string[],
	series: string | null = null,
	languages: string[] = [],
): LibraryBook => ({
	id,
	uuid: null,
	title: `Book ${id}`,
	author_list: [],
	tag_list: tags,
	sortable_title: null,
	file_list: [],
	cover_image: null,
	identifier_list: [],
	description: null,
	is_read: false,
	series,
	series_index: null,
	language_list: languages,
	added_at: "2026-01-01T00:00:00Z",
});

describe("bulk edit", () => {
	it("changes nothing until something is asked", () => {
		expect(bulkEditChanges(NO_BULK_EDIT)).toBe(false);
		expect(bookUpdateFor(book("1", ["Fantasy"]), NO_BULK_EDIT)).toBeNull();
		expect(bulkEditChanges({ ...NO_BULK_EDIT, series: { name: "  " } })).toBe(
			false,
		);
	});

	it("adds and removes tags, keeping the rest in order", () => {
		const update = bookUpdateFor(book("1", ["Fantasy", "Classics"]), {
			...NO_BULK_EDIT,
			addTags: ["Favourites", "fantasy"],
			removeTags: ["classics"],
		});
		expect(update?.tag_list).toEqual(["Fantasy", "Favourites"]);
		expect(update?.series).toBeNull();
		expect(update?.language_list).toBeNull();
	});

	it("leaves out books that already have the edit", () => {
		const books = [book("1", ["Fantasy"]), book("2", [])];
		expect(
			bulkUpdates(books, { ...NO_BULK_EDIT, addTags: ["Fantasy"] }).map(
				(entry) => entry.id,
			),
		).toEqual(["2"]);
	});

	it("sets or clears the series and language for all", () => {
		const earthsea = book("1", [], "Earthsea", ["eng"]);
		expect(
			bookUpdateFor(earthsea, {
				...NO_BULK_EDIT,
				series: { name: "Discworld" },
				language: { code: "fra" },
			}),
		).toMatchObject({ series: "Discworld", language_list: ["fra"] });
		expect(
			bookUpdateFor(earthsea, {
				...NO_BULK_EDIT,
				series: CLEAR,
				language: CLEAR,
			}),
		).toMatchObject({ series: "", language_list: [] });
		expect(
			bookUpdateFor(book("2", []), { ...NO_BULK_EDIT, series: CLEAR }),
		).toBeNull();
	});

	it("lists every tag of the books once", () => {
		expect(
			tagsOfBooks([
				book("1", ["Romance", "Classics"]),
				book("2", ["classics"]),
			]),
		).toEqual(["Classics", "Romance"]);
	});
});
