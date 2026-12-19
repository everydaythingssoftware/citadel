import { describe, expect, it, vi } from "vitest";
import type { Feed, ShelfSourceStatus, SourceConnection } from "@/bindings";
import {
	addDraftSource,
	draftFromFeed,
	draftFromStatus,
	formatRelativeTime,
	hasDraftSource,
	orderedFeeds,
	removeDraftSource,
	saveShelfSourceChanges,
	shelfSourceChanges,
	sourceDisplayName,
	sourceFeedLabel,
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
		expect(sourceFeedLabel("hardcover", "Want to read")).toBe(
			"Hardcover · Want to read",
		);
	});

	it("formats relative refresh times", () => {
		const now = 10_000;
		expect(formatRelativeTime(now - 10, now)).toBe("just now");
		expect(formatRelativeTime(now - 5 * 60, now)).toBe("5 min ago");
		expect(formatRelativeTime(now - 2 * 60 * 60, now)).toBe("2 h ago");
		expect(formatRelativeTime(now - 3 * 24 * 60 * 60, now)).toBe("3 d ago");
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
		matchedBookIds: [],
		unmatchedEntries: [],
	};

	it("orders reading statuses before lists", () => {
		const feeds = [
			feed("list:9", "list"),
			feed("status:1", { readingStatus: "wantToRead" }),
			feed("list:2", "list"),
			feed("status:2", { readingStatus: "read" }),
		];
		expect(orderedFeeds(feeds).map((item) => item.id)).toEqual([
			"status:1",
			"status:2",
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
});
