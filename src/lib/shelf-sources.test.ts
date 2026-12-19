import { describe, expect, it, vi } from "vitest";
import type { Feed, ShelfSourceStatus, SourceConnection } from "@/bindings";
import {
	addDraftSource,
	draftFromFeed,
	draftFromStatus,
	feedNameFromFeed,
	feedNameFromId,
	formatRelativeTime,
	groupedFeeds,
	hasDraftSource,
	orderedFeeds,
	reconcileShelfSources,
	removeDraftSource,
	saveShelfSourceChanges,
	shelfSourceChanges,
	sourceDisplayName,
	sourcesChanged,
} from "./shelf-sources";

const draft = (source: string, feedId: string) => ({
	source,
	feedId,
	feedName: `Feed ${feedId}`,
	feedWebUrl: null,
});

describe("source labels and relative times", () => {
	it("labels Hardcover and other sources in sentence case", () => {
		expect(sourceDisplayName("hardcover")).toBe("Hardcover");
		expect(sourceDisplayName("storygraph")).toBe("Storygraph");
	});

	it("names reading statuses from our enum in sentence case", () => {
		const currently: Feed = {
			id: "status:2",
			name: "Currently Reading",
			kind: { readingStatus: "currentlyReading" },
			entryCount: null,
			updatedAt: null,
			webUrl: null,
		};
		const want: Feed = {
			id: "status:1",
			name: "Want to Read",
			kind: { readingStatus: "wantToRead" },
			entryCount: null,
			updatedAt: null,
			webUrl: null,
		};
		const didNotFinish: Feed = {
			id: "status:5",
			name: "Did Not Finish",
			kind: { readingStatus: "didNotFinish" },
			entryCount: null,
			updatedAt: null,
			webUrl: null,
		};
		const list: Feed = {
			id: "list:9",
			name: "My Own List",
			kind: "list",
			entryCount: null,
			updatedAt: null,
			webUrl: null,
		};
		const feeds: Feed[] = [currently, want, didNotFinish, list];
		expect(feedNameFromFeed(currently)).toBe("Currently reading");
		expect(feedNameFromFeed(want)).toBe("Want to read");
		expect(feedNameFromFeed(didNotFinish)).toBe("Did not finish");
		expect(feedNameFromFeed(list)).toBe("My Own List");
		expect(feedNameFromId("status:1", "Want to Read")).toBe("Want to read");
		expect(feedNameFromId("list:9", "My Own List")).toBe("My Own List");
		const groups = groupedFeeds(feeds);
		expect(groups.statuses.map((feed) => feed.id)).toEqual([
			"status:1",
			"status:2",
			"status:5",
		]);
		expect(groups.lists.map((feed) => feed.id)).toEqual(["list:9"]);
	});

	it("formats relative refresh times in human words", () => {
		const now = 10_000;
		expect(formatRelativeTime(now - 10, now)).toBe("just now");
		expect(formatRelativeTime(now - 60, now)).toBe("1 minute ago");
		expect(formatRelativeTime(now - 5 * 60, now)).toBe("5 minutes ago");
		expect(formatRelativeTime(now - 60 * 60, now)).toBe("1 hour ago");
		expect(formatRelativeTime(now - 2 * 60 * 60, now)).toBe("2 hours ago");
		expect(formatRelativeTime(now - 24 * 60 * 60, now)).toBe("1 day ago");
		expect(formatRelativeTime(now - 3 * 24 * 60 * 60, now)).toBe("3 days ago");
	});

	it("maps a saved status feed to its sentence-case name", () => {
		const status: ShelfSourceStatus = {
			id: "source-1",
			shelfId: "s1",
			source: "hardcover",
			feedId: "status:2",
			feedName: "Currently Reading",
			feedWebUrl: null,
			position: 0,
			createdAt: 100,
			fetchedAt: 100,
			lastAttemptAt: 100,
			status: "ok",
			errorCode: null,
			errorMessage: null,
			unmatchedEntries: [],
		};
		expect(draftFromStatus(status).feedName).toBe("Currently reading");
	});
});

describe("source drafts and saves", () => {
	const connection: SourceConnection = {
		source: "hardcover",
		displayName: "Hardcover",
		accountName: "reader",
		capabilities: ["shelfFeeds"],
		createdAt: 100,
		verifiedAt: 100,
		needsReentry: false,
	};
	const feed = (id: string, kind: Feed["kind"]): Feed => ({
		id,
		name: id,
		kind,
		entryCount: null,
		updatedAt: null,
		webUrl: null,
	});
	const status: ShelfSourceStatus = {
		id: "source-1",
		shelfId: "s1",
		source: "hardcover",
		feedId: "status:1",
		feedName: "Want to read",
		feedWebUrl: null,
		position: 0,
		createdAt: 100,
		fetchedAt: 100,
		lastAttemptAt: 100,
		status: "ok",
		errorCode: null,
		errorMessage: null,
		unmatchedEntries: [],
	};

	it("orders reading statuses before lists", () => {
		const feeds = [
			feed("list:9", "list"),
			feed("status:1", { readingStatus: "wantToRead" }),
			feed("list:2", "list"),
			feed("status:3", { readingStatus: "read" }),
		];
		expect(orderedFeeds(feeds).map((item) => item.id)).toEqual([
			"status:1",
			"status:3",
			"list:9",
			"list:2",
		]);
	});

	it("turns statuses and feeds into drafts, adding and removing without duplicates", () => {
		const first = draftFromStatus(status);
		expect(first).toEqual({
			source: "hardcover",
			feedId: "status:1",
			feedName: "Want to read",
			feedWebUrl: null,
		});
		const fromFeed = draftFromFeed(connection, feed("list:9", "list"));
		const added = addDraftSource([first], fromFeed);
		expect(added).toHaveLength(2);
		expect(addDraftSource(added, fromFeed)).toHaveLength(2);
		expect(hasDraftSource(added, "hardcover", "list:9")).toBe(true);
		expect(removeDraftSource(added, "hardcover", "list:9")).toEqual([first]);
	});

	it("finds added and removed sources for Save and notices Revert changes", () => {
		const baseline = [
			draft("hardcover", "status:1"),
			draft("hardcover", "list:1"),
		];
		const edited = [draft("hardcover", "list:1"), draft("hardcover", "list:2")];
		expect(sourcesChanged(baseline, edited)).toBe(true);
		expect(sourcesChanged(baseline, baseline)).toBe(false);
		expect(shelfSourceChanges(baseline, edited)).toEqual({
			added: [draft("hardcover", "list:2")],
			removed: [draft("hardcover", "status:1")],
		});
	});

	it("saves removals before additions", async () => {
		const calls: string[] = [];
		const commands = {
			removeFromShelf: vi.fn(
				async (_shelfId: string, source: string, feedId: string) => {
					calls.push(`remove:${source}:${feedId}`);
				},
			),
			addToShelf: vi.fn(
				async (_shelfId: string, source: string, feedId: string) => {
					calls.push(`add:${source}:${feedId}`);
					return status;
				},
			),
		};
		await saveShelfSourceChanges(
			"s1",
			{
				added: [draft("hardcover", "list:2")],
				removed: [draft("hardcover", "status:1")],
			},
			commands,
		);
		expect(calls).toEqual([
			"remove:hardcover:status:1",
			"add:hardcover:list:2",
		]);
	});

	it("reconciles save against the shelf's current sources", async () => {
		const calls: string[] = [];
		const commands = {
			removeFromShelf: vi.fn(
				async (_shelfId: string, source: string, feedId: string) => {
					calls.push(`remove:${source}:${feedId}`);
				},
			),
			addToShelf: vi.fn(
				async (_shelfId: string, source: string, feedId: string) => {
					calls.push(`add:${source}:${feedId}`);
					return status;
				},
			),
		};
		const first = draft("hardcover", "status:1");
		const second = draft("hardcover", "status:2");
		const third = draft("hardcover", "list:7");
		// One existing + one new: only the new feed is added.
		await reconcileShelfSources("s1", [first], [first, second], commands);
		expect(calls).toEqual(["add:hardcover:status:2"]);
		// A stale edit baseline that thinks the shelf was empty still adds
		// only the new feed.
		calls.length = 0;
		await reconcileShelfSources("s1", [first], [first, second], commands);
		expect(calls).toEqual(["add:hardcover:status:2"]);
		// Remove one of two.
		calls.length = 0;
		await reconcileShelfSources("s1", [first, second], [second], commands);
		expect(calls).toEqual(["remove:hardcover:status:1"]);
		// Remove and re-add the same feed in one draft is a no-op.
		calls.length = 0;
		await reconcileShelfSources(
			"s1",
			[first, second],
			[second, first],
			commands,
		);
		expect(calls).toEqual([]);
		// Remove one and add another in one save.
		calls.length = 0;
		await reconcileShelfSources(
			"s1",
			[first, second],
			[second, third],
			commands,
		);
		expect(calls).toEqual([
			"remove:hardcover:status:1",
			"add:hardcover:list:7",
		]);
	});
});
