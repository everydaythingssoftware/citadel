import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	BookViewQuery,
	LibraryBookFacets,
	LibraryBookQuery,
} from "@/bindings";

const ipc = vi.hoisted(() => ({
	clbQueryBookFacets: vi.fn(),
	clbQueryBookView: vi.fn(),
	clbQuerySubjectView: vi.fn(),
}));
vi.mock("@/bindings", () => ({ commands: ipc }));

import { createTauriLibrary } from "./tauri";

const query: LibraryBookQuery = {
	text: null,
	author_ids: [],
	series_ids: [],
	tag_ids: [],
	publisher_ids: [],
	languages: ["fra"],
	formats: [],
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

describe("Tauri Library batched views", () => {
	beforeEach(() => vi.resetAllMocks());

	it("passes a book view request and returns its batched response", async () => {
		const request: BookViewQuery = {
			query: { ...query, limit: 150 },
			base_query: {
				text: null,
				tag_ids: [2],
				hide_read: false,
				sort: "TitleAsc",
				limit: 0,
				offset: 0,
			},
			include: ["Facets", "BaseTotal", "BaseFacets", "FilterFields"],
		};
		const view = {
			items: [],
			total: 2,
			next_cursor: "cursor-1",
			base_total: 5,
			facets,
			base_facets: facets,
			filter_fields: ["Tags"],
		};
		ipc.clbQueryBookView.mockResolvedValue({ status: "ok", data: view });
		expect(await createTauriLibrary().queryBookView(request)).toEqual(view);
		expect(ipc.clbQueryBookView).toHaveBeenCalledWith(request);
	});

	it("passes a subject view request and returns its batched response", async () => {
		const request = {
			kind: "Authors" as const,
			search: "Some",
			limit: 10,
			offset: 0,
		};
		const view = { authors: [], series: [], tags: [], publishers: [] };
		ipc.clbQuerySubjectView.mockResolvedValue({ status: "ok", data: view });
		expect(await createTauriLibrary().querySubjectView(request)).toEqual(view);
		expect(ipc.clbQuerySubjectView).toHaveBeenCalledWith(request);
	});

	it("rejects a book view with the library error's message", async () => {
		ipc.clbQueryBookView.mockResolvedValue({
			status: "error",
			error: {
				code: "invalidArgument",
				message: "Cursor does not match query",
			},
		});
		await expect(
			createTauriLibrary().queryBookView({
				query: { ...query, limit: 150 },
				cursor: "stale",
				include: [],
			}),
		).rejects.toThrow("Cursor does not match query");
	});
});
