import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Shelf } from "@/bindings";

const ipc = vi.hoisted(() => ({
	clbQueryShelves: vi.fn(),
	clbQueryBookShelves: vi.fn(),
	clbCmdEnsureDefaultShelf: vi.fn(),
	clbCmdCreateShelf: vi.fn(),
	clbCmdUpdateShelf: vi.fn(),
	clbCmdRenameShelf: vi.fn(),
	clbCmdDeleteShelf: vi.fn(),
	clbCmdReorderShelves: vi.fn(),
	clbCmdImportLegacyShelves: vi.fn(),
}));
vi.mock("@/bindings", () => ({ commands: ipc }));

import type { SmartShelf } from "@/lib/platform/settings/types";
import { tauriShelves as desktopShelves } from "./tauri";
import { createWebShelves } from "./web";
import { legacyShelvesFromSmart, smartShelfFromDto } from "./types";

const wireShelf: Shelf = {
	id: "s1",
	libraryId: "lib-a",
	name: "Unread",
	position: 0,
	rules: {
		match: "All",
		items: [
			{
				kind: "Condition",
				field: "ReadState",
				state: "Unread",
			},
			{
				kind: "Group",
				match: "Any",
				items: [
					{
						kind: "Condition",
						field: "List",
						list: "Tags",
						operator: "AnyOf",
						values: [1, 2],
						none: false,
					},
				],
			},
		],
	},
	query: "dune",
	sortOrder: "nameAz",
	hideRead: true,
	includeBookIds: ["book-1"],
	excludeBookIds: ["book-2"],
	createdAt: 10,
	updatedAt: 20,
};

const smartShelf: SmartShelf = {
	id: "s1",
	name: "Unread",
	filter: {
		query: "",
		sortOrder: "authorAz",
		hideRead: false,
		rules: {
			match: "all",
			items: [{ kind: "condition", field: "tags", verb: "is", values: [7] }],
		},
		libraryId: "lib-a",
	},
};

const json = (data: unknown, status = 200) =>
	new Response(JSON.stringify(data), {
		status,
		headers: { "content-type": "application/json" },
	});

beforeEach(() => {
	for (const method of Object.values(ipc)) method.mockReset();
});

describe("shelf DTO mapping", () => {
	it("maps a backend shelf to the existing SmartShelf shape", () => {
		const mapped = smartShelfFromDto(wireShelf);
		expect(mapped.id).toBe("s1");
		expect(mapped.name).toBe("Unread");
		expect(mapped.filter).toEqual({
			query: "dune",
			sortOrder: "nameAz",
			hideRead: true,
			languages: [],
			formats: [],
			excludedLanguages: [],
			excludedFormats: [],
			sequence: null,
			readState: null,
			anyOf: [],
			libraryId: "lib-a",
			includedBookIds: ["book-1"],
			excludedBookIds: ["book-2"],
			rules: {
				match: "all",
				items: [
					{
						kind: "condition",
						field: "status",
						verb: "is",
						values: ["Unread"],
					},
					{
						kind: "group",
						match: "any",
						items: [
							{
								kind: "condition",
								field: "tags",
								verb: "anyOf",
								values: [1, 2],
							},
						],
					},
				],
			},
		});
	});

	it("derives flat fields from flat stored rules for the pure shelf logic", () => {
		const mapped = smartShelfFromDto({
			...wireShelf,
			rules: {
				match: "All",
				items: [
					{
						kind: "Condition",
						field: "List",
						list: "Tags",
						operator: "AnyOf",
						values: [3, 4],
						none: false,
					},
					{
						kind: "Condition",
						field: "List",
						list: "Languages",
						operator: "NoneOf",
						values: ["fra"],
						none: false,
					},
				],
			},
			hideRead: false,
		});
		expect(mapped.filter).toMatchObject({
			tagIds: [3, 4],
			anyOf: ["tags"],
			excludedLanguages: ["fra"],
			rules: {
				match: "all",
				items: [
					{
						kind: "condition",
						field: "tags",
						verb: "anyOf",
						values: [3, 4],
					},
					{
						kind: "condition",
						field: "languages",
						verb: "isNot",
						values: ["fra"],
					},
				],
			},
		});
	});

	it("maps legacy settings shelves to import entries with changed library ids", () => {
		const entries = legacyShelvesFromSmart(
			[
				smartShelf,
				{
					id: "s2",
					name: "Global",
					filter: { query: "", sortOrder: "authorAz", hideRead: true },
				},
			],
			[{ previousId: "old-lib", id: "lib-a" }],
		);
		expect(entries[0]).toMatchObject({
			id: "s1",
			name: "Unread",
			libraryId: "lib-a",
			query: "",
			sortOrder: "authorAz",
			hideRead: false,
			includeBookIds: [],
			excludeBookIds: [],
			rules: {
				match: "All",
				items: [
					{
						kind: "Condition",
						field: "List",
						list: "Tags",
						operator: "AllOf",
						values: [7],
						none: false,
					},
				],
			},
		});
		expect(entries[1]).toMatchObject({ id: "s2", libraryId: null });

		const remapped = legacyShelvesFromSmart(
			[
				{
					...smartShelf,
					filter: { ...smartShelf.filter, libraryId: "old-lib" },
				},
			],
			[{ previousId: "old-lib", id: "lib-a" }],
		);
		expect(remapped[0]?.libraryId).toBe("lib-a");
	});
});

describe("desktop shelves adapter", () => {
	it("maps commands and their DTO responses", async () => {
		const adapter = desktopShelves;
		ipc.clbQueryShelves.mockResolvedValue({
			status: "ok",
			data: [wireShelf],
		});
		expect(await adapter.list("lib-a")).toEqual([smartShelfFromDto(wireShelf)]);
		expect(ipc.clbQueryShelves).toHaveBeenCalledWith("lib-a");

		ipc.clbCmdEnsureDefaultShelf.mockResolvedValue({
			status: "ok",
			data: wireShelf,
		});
		ipc.clbQueryBookShelves.mockResolvedValue({
			status: "ok",
			data: [
				{
					shelfId: "s1",
					shelfName: "Unread",
					position: 0,
					source: null,
				},
			],
		});
		ipc.clbCmdCreateShelf.mockResolvedValue({ status: "ok", data: wireShelf });
		ipc.clbCmdUpdateShelf.mockResolvedValue({ status: "ok", data: wireShelf });
		ipc.clbCmdRenameShelf.mockResolvedValue({ status: "ok", data: wireShelf });
		ipc.clbCmdDeleteShelf.mockResolvedValue({ status: "ok", data: null });
		ipc.clbCmdReorderShelves.mockResolvedValue({ status: "ok", data: null });
		ipc.clbCmdImportLegacyShelves.mockResolvedValue({
			status: "ok",
			data: { imported: [wireShelf], skipped: [] },
		});

		expect(
			await adapter.ensureDefault("lib-a", {
				name: smartShelf.name,
				filter: smartShelf.filter,
			}),
		).toEqual(smartShelfFromDto(wireShelf));
		expect(ipc.clbCmdEnsureDefaultShelf).toHaveBeenCalledWith("lib-a", {
			name: "Unread",
			rules: expect.any(Object),
			query: "",
			sortOrder: "authorAz",
			hideRead: false,
			includeBookIds: [],
			excludeBookIds: [],
		});
		expect(await adapter.listForBook("lib-a", "book-1")).toEqual([
			{ shelfId: "s1", shelfName: "Unread", position: 0, source: null },
		]);
		expect(ipc.clbQueryBookShelves).toHaveBeenCalledWith("lib-a", "book-1");

		expect(
			await adapter.create("lib-a", {
				name: smartShelf.name,
				filter: smartShelf.filter,
			}),
		).toEqual(smartShelfFromDto(wireShelf));
		expect(ipc.clbCmdCreateShelf).toHaveBeenCalledWith("lib-a", {
			name: "Unread",
			rules: {
				match: "All",
				items: [
					{
						kind: "Condition",
						field: "List",
						list: "Tags",
						operator: "AllOf",
						values: [7],
						none: false,
					},
				],
			},
			query: "",
			sortOrder: "authorAz",
			hideRead: false,
			includeBookIds: [],
			excludeBookIds: [],
		});

		await adapter.update("s1", {
			name: smartShelf.name,
			filter: smartShelf.filter,
		});
		expect(ipc.clbCmdUpdateShelf).toHaveBeenCalledWith("s1", {
			name: "Unread",
			rules: expect.any(Object),
			query: "",
			sortOrder: "authorAz",
			hideRead: false,
			includeBookIds: [],
			excludeBookIds: [],
		});
		expect(await adapter.rename("s1", "Renamed")).toEqual(
			smartShelfFromDto(wireShelf),
		);
		expect(ipc.clbCmdRenameShelf).toHaveBeenCalledWith("s1", "Renamed");
		await adapter.delete("s1");
		expect(ipc.clbCmdDeleteShelf).toHaveBeenCalledWith("s1");
		await adapter.reorder("lib-a", ["s2", "s1"]);
		expect(ipc.clbCmdReorderShelves).toHaveBeenCalledWith("lib-a", [
			"s2",
			"s1",
		]);
		expect(await adapter.importLegacy([])).toEqual({
			imported: [wireShelf],
			skipped: [],
		});
	});

	it("propagates command errors", async () => {
		const adapter = desktopShelves;
		ipc.clbCmdRenameShelf.mockResolvedValue({
			status: "error",
			error: "A shelf named 'X' already exists.",
		});
		await expect(adapter.rename("s1", "X")).rejects.toThrow(
			"A shelf named 'X' already exists.",
		);
	});
});

describe("web shelves adapter", () => {
	it("lists, creates, updates, renames, deletes and reorders through HTTP", async () => {
		const requests: Request[] = [];
		const adapter = createWebShelves({
			baseUrl: "https://citadel.test",
			fetch: async (request) => {
				requests.push(request);
				const url = new URL(request.url);
				if (url.pathname === "/api/v0/shelves/by-book/book-1")
					return json([
						{
							shelfId: "s1",
							shelfName: "Unread",
							position: 0,
							source: null,
						},
					]);
				if (request.method === "GET") return json([wireShelf]);
				if (request.method === "DELETE")
					return new Response(null, { status: 204 });
				if (url.pathname === "/api/v0/shelves/order")
					return new Response(null, { status: 204 });
				return json(wireShelf);
			},
		});
		const mapped = smartShelfFromDto(wireShelf);

		expect(await adapter.list("ignored")).toEqual([mapped]);
		expect(requests[0]?.url).toBe("https://citadel.test/api/v0/shelves");
		expect(requests[0]?.method).toBe("GET");

		expect(
			await adapter.ensureDefault("ignored", {
				name: "Unread",
				filter: smartShelf.filter,
			}),
		).toEqual(mapped);
		expect(requests[1]?.method).toBe("POST");
		expect(requests[1]?.url).toBe(
			"https://citadel.test/api/v0/shelves/default",
		);
		expect(await adapter.listForBook("ignored", "book-1")).toEqual([
			{ shelfId: "s1", shelfName: "Unread", position: 0, source: null },
		]);
		expect(requests[2]?.url).toBe(
			"https://citadel.test/api/v0/shelves/by-book/book-1",
		);

		expect(
			await adapter.create("ignored", {
				name: "Unread",
				filter: smartShelf.filter,
			}),
		).toEqual(mapped);
		expect(requests[3]?.method).toBe("POST");
		expect(requests[3]?.url).toBe("https://citadel.test/api/v0/shelves");
		expect(await requests[3]?.json()).toMatchObject({
			name: "Unread",
			sortOrder: "authorAz",
			hideRead: false,
			rules: { match: "All" },
		});

		expect(
			await adapter.update("s1", {
				name: "Unread",
				filter: smartShelf.filter,
			}),
		).toEqual(mapped);
		expect(requests[4]?.method).toBe("PUT");
		expect(requests[4]?.url).toBe("https://citadel.test/api/v0/shelves/s1");

		expect(await adapter.rename("s1", "Renamed")).toEqual(mapped);
		expect(requests[5]?.url).toBe(
			"https://citadel.test/api/v0/shelves/s1/name",
		);
		expect(await requests[5]?.json()).toEqual({ name: "Renamed" });

		await adapter.delete("s1");
		expect(requests[6]?.method).toBe("DELETE");
		expect(requests[6]?.url).toBe("https://citadel.test/api/v0/shelves/s1");

		await adapter.reorder("ignored", ["s2", "s1"]);
		expect(requests[7]?.method).toBe("PUT");
		expect(requests[7]?.url).toBe("https://citadel.test/api/v0/shelves/order");
		expect(await requests[7]?.json()).toEqual({ orderedIds: ["s2", "s1"] });

		await expect(adapter.importLegacy([])).rejects.toThrow("unavailable");
	});

	it("surfaces the server's error message", async () => {
		const adapter = createWebShelves({
			baseUrl: "https://citadel.test",
			fetch: async () =>
				json(
					{
						code: "conflict",
						message: "A shelf named 'X' already exists.",
					},
					409,
				),
		});
		await expect(adapter.rename("s1", "X")).rejects.toThrow(
			"A shelf named 'X' already exists.",
		);
	});
});
