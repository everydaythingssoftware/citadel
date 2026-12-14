import { describe, expect, it } from "vitest";
import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import {
	type ShelfContents,
	shelfFilterOf,
	shelfInLibrary,
	shelfLists,
} from "./shelves";

const baseFilter: SmartShelfFilter = {
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
};

describe("shelf library scope", () => {
	it("lists a scoped shelf only in its own library", () => {
		const shelf = { ...baseFilter, tagId: 7, libraryId: "lib-a" };
		expect(shelfInLibrary(shelf, "lib-a")).toBe(true);
		expect(shelfInLibrary(shelf, "lib-b")).toBe(false);
		expect(shelfInLibrary(baseFilter, "lib-b")).toBe(true);
	});
});

describe("shelfLists", () => {
	it("reads a shelf without ids as four empty lists", () => {
		expect(shelfLists(baseFilter)).toEqual({
			authorIds: [],
			seriesIds: [],
			tagIds: [],
			publisherIds: [],
		});
	});

	it("reads the lists as saved, in their order", () => {
		expect(
			shelfLists({
				...baseFilter,
				authorIds: ["9", "2"],
				seriesIds: [4],
				tagIds: [8, 3],
				publisherIds: [1],
			}),
		).toEqual({
			authorIds: ["9", "2"],
			seriesIds: [4],
			tagIds: [8, 3],
			publisherIds: [1],
		});
	});

	it("folds the single ids of a shelf saved before lists into lists", () => {
		expect(
			shelfLists({
				...baseFilter,
				authorId: "12",
				seriesId: 2,
				tagId: 7,
				publisherId: 3,
			}),
		).toEqual({
			authorIds: ["12"],
			seriesIds: [2],
			tagIds: [7],
			publisherIds: [3],
		});
	});

	it("adds a single id to a list that lacks it, once", () => {
		expect(shelfLists({ ...baseFilter, tagIds: [3], tagId: 7 }).tagIds).toEqual(
			[3, 7],
		);
		expect(
			shelfLists({ ...baseFilter, tagIds: [7, 3], tagId: 7 }).tagIds,
		).toEqual([7, 3]);
	});

	it("removes duplicates from a stored list", () => {
		expect(
			shelfLists({ ...baseFilter, authorIds: ["1", "2", "1"] }).authorIds,
		).toEqual(["1", "2"]);
	});

	it("does not change the filter it reads", () => {
		const filter = { ...baseFilter, tagIds: [3], tagId: 7 };
		shelfLists(filter);
		expect(filter).toEqual({ ...baseFilter, tagIds: [3], tagId: 7 });
	});
});

describe("shelfFilterOf", () => {
	const contents: ShelfContents = {
		query: "dune",
		sortOrder: "nameAz",
		hideRead: true,
		authorIds: [],
		seriesIds: [],
		tagIds: [],
		publisherIds: [],
	};

	it("saves a view without ids as a global shelf with no list keys", () => {
		const saved = shelfFilterOf(contents, "lib-a");
		expect(saved).toEqual({
			query: "dune",
			sortOrder: "nameAz",
			hideRead: true,
		});
		expect(Object.keys(saved)).toEqual(["query", "sortOrder", "hideRead"]);
	});

	it("saves lists, omits the empty ones and scopes the shelf to the library", () => {
		expect(
			shelfFilterOf(
				{ ...contents, authorIds: ["12"], tagIds: [3, 4] },
				"lib-a",
			),
		).toEqual({
			query: "dune",
			sortOrder: "nameAz",
			hideRead: true,
			authorIds: ["12"],
			tagIds: [3, 4],
			libraryId: "lib-a",
		});
	});

	it("leaves out the library when none is known", () => {
		const saved = shelfFilterOf({ ...contents, publisherIds: [5] }, undefined);
		expect(saved.publisherIds).toEqual([5]);
		expect("libraryId" in saved).toBe(false);
	});

	it("never writes the single-id fields or anything else it is handed", () => {
		const saved = shelfFilterOf(
			{
				...contents,
				seriesIds: [2, 2],
				seriesId: 9,
				custom: { tagIds: [1] },
			} as ShelfContents,
			"lib-a",
		);
		expect(saved).toEqual({
			query: "dune",
			sortOrder: "nameAz",
			hideRead: true,
			seriesIds: [2],
			libraryId: "lib-a",
		});
	});

	it("round-trips through shelfLists", () => {
		const lists = {
			authorIds: ["1", "2"],
			seriesIds: [3],
			tagIds: [4, 5],
			publisherIds: [6],
		};
		expect(
			shelfLists(shelfFilterOf({ ...contents, ...lists }, "lib-a")),
		).toEqual(lists);
	});

	it("keeps a shelf with ids out of other libraries", () => {
		const saved = shelfFilterOf({ ...contents, tagIds: [7] }, "lib-a");
		expect(shelfInLibrary(saved, "lib-a")).toBe(true);
		expect(shelfInLibrary(saved, "lib-b")).toBe(false);
		expect(shelfInLibrary(saved, undefined)).toBe(false);
	});
});
