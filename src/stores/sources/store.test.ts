import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed, PreparedSourceFeed, SourceConnection } from "@/bindings";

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

import { type ShelfSourceDraft, sourceKey } from "@/lib/shelf-sources";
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
		savingSources: {},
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

describe("sources store feeds", () => {
	const connection = {
		source: "hardcover",
		displayName: "Hardcover",
		accountName: "reader",
		needsReentry: false,
	} as SourceConnection;
	const feed = {
		id: "status:1",
		name: "Want to read",
		kind: { readingStatus: "wantToRead" },
		webUrl: null,
	} as Feed;

	it("fetches a connection's feeds as soon as the connection is known", async () => {
		service.connections.mockResolvedValue([connection]);
		service.feeds.mockResolvedValue([feed]);
		await useSources.getState().loadConnections();
		await vi.waitFor(() =>
			expect(useSources.getState().feedsBySource.hardcover).toEqual([feed]),
		);
		expect(service.feeds).toHaveBeenCalledWith("hardcover");
	});

	it("refreshes known feeds without a loading state, keeping them on error", async () => {
		useSources.setState({ feedsBySource: { hardcover: [feed] } });
		let fail: (error: Error) => void = () => {};
		service.feeds.mockReturnValue(
			new Promise((_, reject) => {
				fail = reject;
			}),
		);
		const pending = useSources.getState().loadFeeds("hardcover", true);
		expect(useSources.getState().feedsLoading).toBeNull();
		fail(new Error("offline"));
		await pending;
		expect(useSources.getState().feedsBySource.hardcover).toEqual([feed]);
		expect(useSources.getState().feedsError).toBeNull();
	});

	it("refreshes known connections without a loading state", async () => {
		useSources.setState({ connections: [connection], connectionsLoaded: true });
		let finish: (value: SourceConnection[]) => void = () => {};
		service.connections.mockReturnValue(
			new Promise<SourceConnection[]>((done) => {
				finish = done;
			}),
		);
		service.feeds.mockResolvedValue([]);
		const pending = useSources.getState().loadConnections(true);
		expect(useSources.getState().connectionsLoading).toBe(false);
		finish([connection]);
		await pending;
	});
});

describe("sources store background saves", () => {
	const draft = {
		source: "hardcover",
		feedId: "status:1",
		feedName: "Want to read",
	} as unknown as ShelfSourceDraft;

	const deferred = () => {
		const control = {
			started: false,
			resolve: () => {},
			reject: (_error: Error) => {},
		};
		const work = () =>
			new Promise<void>((resolve, reject) => {
				control.started = true;
				control.resolve = resolve;
				control.reject = reject;
			});
		return { control, work };
	};

	it("shows a shelf's sources as saved at once and clears them once saved", async () => {
		const { control, work } = deferred();
		const saving = useSources
			.getState()
			.saveShelfSources("shelf", [draft], work);
		expect(useSources.getState().savingSources.shelf).toEqual([draft]);
		await vi.waitFor(() => expect(control.started).toBe(true));
		control.resolve();
		await saving;
		expect(useSources.getState().savingSources.shelf).toBeUndefined();
	});

	it("runs saves one after another, and clears a failed one", async () => {
		const { control, work } = deferred();
		let secondRan = false;
		const first = useSources.getState().saveShelfSources("a", [draft], work);
		const second = useSources.getState().saveShelfSources("b", [], async () => {
			secondRan = true;
		});
		await vi.waitFor(() => expect(control.started).toBe(true));
		expect(secondRan).toBe(false);
		control.reject(new Error("offline"));
		await expect(first).rejects.toThrow("offline");
		await second;
		expect(secondRan).toBe(true);
		expect(useSources.getState().savingSources).toEqual({});
	});
});
