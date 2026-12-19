import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
	clbQuerySourceConnections: vi.fn(),
	clbQuerySourceFeeds: vi.fn(),
	clbCmdPrepareSourceFeed: vi.fn(),
	clbQueryShelfSources: vi.fn(),
	clbCmdAddShelfSource: vi.fn(),
	clbCmdCopyShelfSources: vi.fn(),
	clbCmdRemoveShelfSource: vi.fn(),
	clbCmdRefreshShelfSource: vi.fn(),
}));
vi.mock("@/bindings", () => ({ commands: ipc }));

import { tauriSources } from "./tauri";
import { createWebSources } from "./web";

const json = (data: unknown, status = 200) =>
	new Response(JSON.stringify(data), {
		status,
		headers: { "content-type": "application/json" },
	});

const connection = {
	source: "hardcover",
	displayName: "Hardcover",
	accountName: "reader",
	capabilities: ["shelfFeeds"],
	createdAt: 100,
	verifiedAt: 100,
	needsReentry: false,
};
const feed = {
	id: "status:1",
	name: "Want to read",
	kind: { readingStatus: "wantToRead" },
	entryCount: 2,
	updatedAt: null,
	webUrl: "https://hardcover.app/@reader/books/want-to-read",
};
const status = {
	id: "source-1",
	shelfId: "s1",
	source: "hardcover",
	feedId: "status:1",
	feedName: "Want to read",
	feedWebUrl: feed.webUrl,
	position: 0,
	createdAt: 100,
	fetchedAt: 100,
	lastAttemptAt: 100,
	status: "ok",
	errorCode: null,
	errorMessage: null,
	matchedBookIds: [],
	unmatchedEntries: [],
};
const prepared = {
	source: "hardcover",
	feedId: "status:1",
	feedName: "Want to read",
	feedWebUrl: feed.webUrl,
	fetchedAt: 200,
	lastAttemptAt: 200,
	status: "ok",
	errorCode: null,
	errorMessage: null,
	matchedBookIds: ["1", "2"],
	unmatchedCount: 0,
	unmatchedEntries: [],
};
const snapshot = {
	source: "hardcover",
	feedId: "status:1",
	fetchedAt: 200,
	lastAttemptAt: 200,
	status: "ok",
	errorCode: null,
	errorMessage: null,
};

beforeEach(() => {
	for (const method of Object.values(ipc)) method.mockReset();
});

describe("desktop sources adapter", () => {
	it("maps source commands and their responses", async () => {
		ipc.clbQuerySourceConnections.mockResolvedValue({
			status: "ok",
			data: [connection],
		});
		ipc.clbQuerySourceFeeds.mockResolvedValue({ status: "ok", data: [feed] });
		ipc.clbCmdPrepareSourceFeed.mockResolvedValue({
			status: "ok",
			data: prepared,
		});
		ipc.clbQueryShelfSources.mockResolvedValue({
			status: "ok",
			data: [status],
		});
		ipc.clbCmdAddShelfSource.mockResolvedValue({
			status: "ok",
			data: status,
		});
		ipc.clbCmdCopyShelfSources.mockResolvedValue({
			status: "ok",
			data: [status],
		});
		ipc.clbCmdRemoveShelfSource.mockResolvedValue({ status: "ok", data: null });
		ipc.clbCmdRefreshShelfSource.mockResolvedValue({
			status: "ok",
			data: snapshot,
		});

		expect(await tauriSources.connections()).toEqual([connection]);
		expect(await tauriSources.feeds("hardcover")).toEqual([feed]);
		expect(ipc.clbQuerySourceFeeds).toHaveBeenCalledWith("hardcover");
		expect(await tauriSources.prepareFeed("hardcover", "status:1")).toEqual(
			prepared,
		);
		expect(ipc.clbCmdPrepareSourceFeed).toHaveBeenCalledWith(
			"hardcover",
			"status:1",
		);
		expect(await tauriSources.shelfSources("s1")).toEqual([status]);
		expect(
			await tauriSources.addToShelf("s1", "hardcover", "status:1"),
		).toEqual(status);
		expect(ipc.clbCmdAddShelfSource).toHaveBeenCalledWith(
			"s1",
			"hardcover",
			"status:1",
		);
		expect(await tauriSources.copyToShelf("s1", "s2")).toEqual([status]);
		expect(ipc.clbCmdCopyShelfSources).toHaveBeenCalledWith("s1", "s2");
		await tauriSources.removeFromShelf("s1", "hardcover", "status:1");
		expect(ipc.clbCmdRemoveShelfSource).toHaveBeenCalledWith(
			"s1",
			"hardcover",
			"status:1",
		);
		expect(await tauriSources.refresh("hardcover", "status:1")).toEqual(
			snapshot,
		);
	});

	it("propagates command errors", async () => {
		ipc.clbCmdRefreshShelfSource.mockResolvedValue({
			status: "error",
			error: "Refreshing Hardcover is limited to 3 times every 10 minutes",
		});
		await expect(tauriSources.refresh("hardcover", "status:1")).rejects.toThrow(
			"limited to 3 times",
		);
	});
});

describe("web sources adapter", () => {
	it("lists connections and feeds, adds and removes sources and refreshes", async () => {
		const requests: Request[] = [];
		const adapter = createWebSources({
			baseUrl: "https://citadel.test",
			fetch: async (request) => {
				requests.push(request);
				const url = new URL(request.url);
				if (url.pathname === "/api/v0/sources/connections")
					return json([connection]);
				if (url.pathname.endsWith("/feeds")) return json([feed]);
				if (url.pathname.endsWith("/prepare")) return json(prepared);
				if (url.pathname.endsWith("/refresh")) return json(snapshot);
				if (request.method === "DELETE")
					return new Response(null, { status: 204 });
				if (request.method === "POST" && url.pathname.endsWith("/sources"))
					return json(status, 201);
				if (url.pathname.endsWith("/sources/copy")) return json([status]);
				return json([status]);
			},
		});

		expect(await adapter.connections()).toEqual([connection]);
		expect(await adapter.feeds("hardcover")).toEqual([feed]);
		expect(await adapter.prepareFeed("hardcover", "status:1")).toEqual(
			prepared,
		);
		expect(await adapter.shelfSources("s1")).toEqual([status]);
		expect(await adapter.addToShelf("s1", "hardcover", "status:1")).toEqual(
			status,
		);
		expect(await requests[4]?.json()).toEqual({
			source: "hardcover",
			feedId: "status:1",
		});
		await adapter.removeFromShelf("s1", "hardcover", "status:1");
		expect(requests[5]?.method).toBe("DELETE");
		expect(await adapter.copyToShelf("s1", "s2")).toEqual([status]);
		expect(await requests[6]?.json()).toEqual({ fromShelfId: "s1" });
		expect(await adapter.refresh("hardcover", "status:1")).toEqual(snapshot);

		expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
			"/api/v0/sources/connections",
			"/api/v0/sources/hardcover/feeds",
			"/api/v0/sources/hardcover/feeds/status%3A1/prepare",
			"/api/v0/shelves/s1/sources",
			"/api/v0/shelves/s1/sources",
			"/api/v0/shelves/s1/sources/hardcover/status%3A1",
			"/api/v0/shelves/s2/sources/copy",
			"/api/v0/sources/hardcover/feeds/status%3A1/refresh",
		]);
	});

	it("surfaces the capped refresh message", async () => {
		const adapter = createWebSources({
			baseUrl: "https://citadel.test",
			fetch: async () =>
				json(
					{
						code: "rateLimited",
						message: "You can refresh again in about 5 minutes.",
					},
					429,
				),
		});
		await expect(adapter.refresh("hardcover", "status:1")).rejects.toThrow(
			"You can refresh again in about 5 minutes.",
		);
	});
});
