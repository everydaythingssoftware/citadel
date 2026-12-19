import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed, SourceConnection } from "@/bindings";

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

import { EMPTY_LAYER } from "@/lib/shelf-layer";
import {
	initEditingShelfSources,
	setEditingShelf,
	setEditingShelfSources,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useSources } from "@/stores/sources/store";
import { addSourceToDraft, refreshSourceData } from "./use-shelf-sources";

const connection: SourceConnection = {
	source: "hardcover",
	displayName: "Hardcover",
	accountName: "sample-reader",
	capabilities: ["shelfFeeds"],
	createdAt: 100,
	verifiedAt: 100,
	needsReentry: false,
};

const feed = (id: string, name: string): Feed => ({
	id,
	name,
	kind: { readingStatus: "wantToRead" },
	entryCount: null,
	updatedAt: null,
	webUrl: null,
});

const status = (feedId: string, feedName: string) => ({
	id: `source-${feedId}`,
	shelfId: "s1",
	source: "hardcover",
	feedId,
	feedName,
	feedWebUrl: null,
	position: 0,
	createdAt: 100,
	fetchedAt: 100,
	lastAttemptAt: 100,
	status: "ok" as const,
	errorCode: null,
	errorMessage: null,
	matchedBookIds: [],
	unmatchedEntries: [],
});

const draft = (feedId: string, feedName: string) => ({
	source: "hardcover",
	feedId,
	feedName,
	feedWebUrl: null,
});

beforeEach(() => {
	for (const method of Object.values(service)) method.mockReset();
	service.prepareFeed.mockResolvedValue({
		source: "hardcover",
		feedId: "status:2",
		feedName: "Currently reading",
		feedWebUrl: null,
		fetchedAt: 100,
		lastAttemptAt: 100,
		status: "ok",
		errorCode: null,
		errorMessage: null,
		matchedBookIds: [],
		unmatchedCount: 0,
		unmatchedEntries: [],
	});
	service.shelfSources.mockResolvedValue([status("status:1", "Want to read")]);
	useShelfSession.setState({
		editingShelfId: null,
		editingMembers: null,
		editingSourceBaseline: null,
		editingSources: null,
		editingDraft: null,
		layerShelfId: null,
		layer: EMPTY_LAYER,
	});
	useSources.setState({
		connections: [connection],
		connectionsLoaded: true,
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

describe("Edit Shelf source session", () => {
	it("prepares a chosen feed at once and keeps a saved source in the draft", async () => {
		useSources.setState({
			byShelf: { s1: [status("status:1", "Want to read")] },
			loadedShelves: { s1: true },
		});
		setEditingShelf("s1", { included: [], excluded: [] });
		initEditingShelfSources("s1", [draft("status:1", "Want to read")]);
		addSourceToDraft("s1", connection, feed("status:2", "Currently reading"));
		expect(
			useShelfSession.getState().editingSources?.map((item) => item.feedId),
		).toEqual(["status:1", "status:2"]);
		expect(service.prepareFeed).toHaveBeenCalledWith("hardcover", "status:2");
	});

	it("loads a shelf's saved sources before adding a feed to the baseline", async () => {
		setEditingShelf("s1", { included: [], excluded: [] });
		addSourceToDraft("s1", connection, feed("status:2", "Currently reading"));
		expect(useShelfSession.getState().editingSources).toBeNull();
		await Promise.resolve();
		await Promise.resolve();
		expect(
			useShelfSession
				.getState()
				.editingSourceBaseline?.map((item) => item.feedId),
		).toEqual(["status:1"]);
		expect(
			useShelfSession.getState().editingSources?.map((item) => item.feedId),
		).toEqual(["status:1", "status:2"]);
	});

	it("refreshes saved shelf sources and re-prepares only new draft feeds", async () => {
		useSources.setState({
			byShelf: { s1: [status("status:1", "Want to read")] },
			loadedShelves: { s1: true },
		});
		setEditingShelf("s1", { included: [], excluded: [] });
		initEditingShelfSources("s1", [draft("status:1", "Want to read")]);
		setEditingShelfSources("s1", [
			draft("status:1", "Want to read"),
			draft("status:2", "Currently reading"),
		]);
		refreshSourceData();
		expect(service.shelfSources).toHaveBeenCalledWith("s1");
		expect(service.prepareFeed).toHaveBeenCalledTimes(1);
		expect(service.prepareFeed).toHaveBeenCalledWith("hardcover", "status:2");
	});
});
