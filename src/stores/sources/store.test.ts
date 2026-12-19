import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PreparedSourceFeed } from "@/bindings";

const service = vi.hoisted(() => ({
	connections: vi.fn(),
	feeds: vi.fn(),
	prepareFeed: vi.fn(),
	shelfSources: vi.fn(),
	addToShelf: vi.fn(),
	removeFromShelf: vi.fn(),
	refresh: vi.fn(),
}));
vi.mock("@/lib/services/sources", () => ({ sources: service }));

import { sourceKey } from "@/lib/shelf-sources";
import { useSources } from "./store";

const prepared: PreparedSourceFeed = {
	source: "hardcover",
	feedId: "status:2",
	feedName: "Currently reading",
	feedWebUrl: "https://hardcover.app/@reader/books/currently-reading",
	fetchedAt: 100,
	lastAttemptAt: 100,
	status: "ok",
	errorCode: null,
	errorMessage: null,
	matchedBookIds: ["1"],
	unmatchedCount: 0,
	unmatchedEntries: [],
};

beforeEach(() => {
	for (const method of Object.values(service)) method.mockReset();
	useSources.setState({
		connections: [],
		connectionsLoaded: false,
		connectionsLoading: false,
		connectionsError: null,
		feedsBySource: {},
		feedsLoading: null,
		feedsError: null,
		byShelf: {},
		loadedShelves: {},
		prepared: {},
		prepareErrors: {},
		fetching: {},
	});
});

describe("sources store preparation", () => {
	it("marks a feed as fetching, then stores its prepared result", async () => {
		let resolve: (value: PreparedSourceFeed) => void = () => {};
		service.prepareFeed.mockReturnValue(
			new Promise<PreparedSourceFeed>((done) => {
				resolve = done;
			}),
		);
		const pending = useSources.getState().prepareFeed("hardcover", "status:2");
		const key = sourceKey("hardcover", "status:2");
		expect(useSources.getState().fetching[key]).toBe(true);
		resolve(prepared);
		expect(await pending).toEqual(prepared);
		expect(useSources.getState().fetching[key]).toBeUndefined();
		expect(useSources.getState().prepared[key]).toEqual(prepared);
		expect(useSources.getState().prepareErrors[key]).toBeUndefined();
	});

	it("stores a prepare failure for the chip and popover", async () => {
		service.prepareFeed.mockRejectedValue(new Error("Offline"));
		expect(
			await useSources.getState().prepareFeed("hardcover", "status:2"),
		).toBeNull();
		const key = sourceKey("hardcover", "status:2");
		expect(useSources.getState().fetching[key]).toBeUndefined();
		expect(useSources.getState().prepareErrors[key]).toBe("Offline");
	});

	it("clears fetching when a refresh fails and lets the cap message out", async () => {
		service.refresh.mockRejectedValue(
			new Error("You can refresh again in about 10 minutes."),
		);
		await expect(
			useSources.getState().refreshShelfSource("hardcover", "status:2"),
		).rejects.toThrow("You can refresh again in about 10 minutes.");
		const key = sourceKey("hardcover", "status:2");
		expect(useSources.getState().fetching[key]).toBeUndefined();
	});

	it("reloads loaded shelf sources on invalidation", async () => {
		service.shelfSources.mockResolvedValue([]);
		useSources.setState({
			byShelf: { s1: [] },
			loadedShelves: { s1: true },
		});
		await useSources.getState().reloadShelfSources();
		expect(service.shelfSources).toHaveBeenCalledWith("s1");
	});
});
