import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryBookFacets, LibraryBookQuery } from "@/bindings";

const ipc = vi.hoisted(() => ({
	clbQueryBookFacets: vi.fn(),
}));
vi.mock("@/bindings", () => ({ commands: ipc }));

import { createTauriLibrary } from "./tauri";

const query: LibraryBookQuery = {
	text: null,
	author_id: null,
	series_id: null,
	tag_id: null,
	publisher_id: null,
	language: "fra",
	format: null,
	sequence: "FirstInSeries",
	read_state: null,
	hide_read: false,
	sort: "TitleAsc",
	limit: 0,
	offset: 0,
};
const facets: LibraryBookFacets = {
	total: 1,
	has_read_column: false,
	read: 0,
	unread: 1,
	first_in_series: 1,
	in_series: 1,
	standalone: 0,
	languages: [{ value: "fra", count: 1 }],
	formats: [],
	tags: [],
	authors: [{ id: "3", name: "Someone", count: 1 }],
};

describe("Tauri Library facets", () => {
	beforeEach(() => vi.resetAllMocks());

	it("passes the query to the facets command and returns its counts", async () => {
		ipc.clbQueryBookFacets.mockResolvedValue({ status: "ok", data: facets });
		expect(await createTauriLibrary().queryBookFacets(query)).toEqual(facets);
		expect(ipc.clbQueryBookFacets).toHaveBeenCalledWith(query);
	});

	it("rejects with the library error's message", async () => {
		ipc.clbQueryBookFacets.mockResolvedValue({
			status: "error",
			error: { code: "unavailable", message: "No library is open" },
		});
		await expect(createTauriLibrary().queryBookFacets(query)).rejects.toThrow(
			"No library is open",
		);
	});
});
