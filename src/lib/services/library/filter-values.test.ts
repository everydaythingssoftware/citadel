import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilterValuePage, LibraryBookQuery } from "@/bindings";

const ipc = vi.hoisted(() => ({
	clbQueryFilterValues: vi.fn(),
	clbQueryFilterFields: vi.fn(),
}));
vi.mock("@/bindings", () => ({ commands: ipc }));

import { createHttpLibrary } from "./http";
import { createTauriLibrary } from "./tauri";
import { FILTER_VALUES_LIMIT, filterValuesRequest } from "./types";

/** An author's page with a shelf's added book: the page's own query. */
const authorPage: LibraryBookQuery = {
	text: null,
	author_ids: ["12"],
	series_ids: [],
	tag_ids: [],
	publisher_ids: [],
	include_book_ids: ["40"],
	match_any: [],
	hide_read: false,
	sort: "TitleAsc",
	limit: 50,
	offset: 0,
};
const page: FilterValuePage = {
	values: [
		{ value: 3, name: "The Expanse" },
		{ value: 9, name: "The Dagger and the Coin" },
	],
	more: false,
};

describe("filterValuesRequest", () => {
	it("lists the default number of values for no search", () => {
		expect(filterValuesRequest(authorPage, "Series")).toEqual({
			query: authorPage,
			field: "Series",
			search: null,
			limit: FILTER_VALUES_LIMIT,
		});
	});

	it("drops a blank search and keeps the limit within what one request lists", () => {
		expect(filterValuesRequest(authorPage, "Tags", "  ", 0)).toMatchObject({
			search: null,
			limit: 1,
		});
		expect(filterValuesRequest(authorPage, "Tags", "fan", 5000)).toMatchObject({
			search: "fan",
			limit: 1000,
		});
	});
});

describe("Tauri Library filter values", () => {
	beforeEach(() => vi.resetAllMocks());

	it("asks for one field's values in the page's scope", async () => {
		ipc.clbQueryFilterValues.mockResolvedValue({ status: "ok", data: page });
		const library = createTauriLibrary();
		expect(
			await library.listFilterValues(authorPage, "Series", "the", 20),
		).toEqual(page);
		expect(ipc.clbQueryFilterValues).toHaveBeenCalledWith({
			query: authorPage,
			field: "Series",
			search: "the",
			limit: 20,
		});
	});

	it("passes None through: empty fields in the query, has_empty back", async () => {
		const noSeries: LibraryBookQuery = {
			...authorPage,
			empty_fields: ["Series"],
			match_any: ["Series"],
			series_ids: [3],
		};
		const answer: FilterValuePage = { ...page, has_empty: true };
		ipc.clbQueryFilterValues.mockResolvedValue({ status: "ok", data: answer });
		const values = await createTauriLibrary().listFilterValues(
			noSeries,
			"Series",
		);
		expect(values.has_empty).toBe(true);
		expect(ipc.clbQueryFilterValues).toHaveBeenCalledWith(
			expect.objectContaining({
				query: expect.objectContaining({ empty_fields: ["Series"] }),
			}),
		);
	});

	it("lists the fields that have values", async () => {
		ipc.clbQueryFilterFields.mockResolvedValue({
			status: "ok",
			data: ["Authors", "Tags"],
		});
		expect(await createTauriLibrary().listFilterFields(authorPage)).toEqual([
			"Authors",
			"Tags",
		]);
		expect(ipc.clbQueryFilterFields).toHaveBeenCalledWith(authorPage);
	});

	it("rejects with the library error's message", async () => {
		ipc.clbQueryFilterValues.mockResolvedValue({
			status: "error",
			error: { code: "unavailable", message: "No library is open" },
		});
		await expect(
			createTauriLibrary().listFilterValues(authorPage, "Authors"),
		).rejects.toThrow("No library is open");
	});
});

describe("HTTP Library filter values", () => {
	const json = (data: unknown) =>
		new Response(JSON.stringify(data), {
			status: 200,
			headers: { "content-type": "application/json" },
		});

	it("posts the request for a field's values and for the fields", async () => {
		const requests: Request[] = [];
		const library = createHttpLibrary({
			baseUrl: "https://citadel.test",
			fetch: async (request) => {
				requests.push(request);
				return json(
					new URL(request.url).pathname.endsWith("filter-fields")
						? ["Series"]
						: page,
				);
			},
		});
		expect(await library.listFilterValues(authorPage, "Series")).toEqual(page);
		expect(await library.listFilterFields(authorPage)).toEqual(["Series"]);
		expect(requests.map((request) => request.url)).toEqual([
			"https://citadel.test/api/v0/books/filter-values",
			"https://citadel.test/api/v0/books/filter-fields",
		]);
		expect(await requests[0]?.json()).toEqual({
			query: authorPage,
			field: "Series",
			search: null,
			limit: FILTER_VALUES_LIMIT,
		});
		expect(await requests[1]?.json()).toEqual(authorPage);
	});
});
