import type {
	Feed,
	PreparedSourceFeed,
	ReadingStatus,
	ShelfSourceStatus,
	SourceConnection,
	SourceFeedRef,
	SourceId,
} from "@/bindings";
import { pluralize } from "@/lib/book-count";

export interface ShelfSourceDraft {
	source: SourceId;
	feedId: string;
	feedName: string;
	feedWebUrl: string | null;
}

export const sourceKey = (source: SourceId, feedId: string): string =>
	`${source}\u0000${feedId}`;

export const draftSourceKey = (source: ShelfSourceDraft): string =>
	sourceKey(source.source, source.feedId);

export const sourceDisplayName = (source: SourceId): string => {
	if (source === "hardcover") return "Hardcover";
	return source.length === 0
		? source
		: source.charAt(0).toUpperCase() + source.slice(1);
};

export const READING_STATUS_NAMES: Record<ReadingStatus, string> = {
	wantToRead: "Want to read",
	currentlyReading: "Currently reading",
	read: "Read",
	paused: "Paused",
	didNotFinish: "Did not finish",
	ignored: "Ignored",
};

const READING_STATUS_BY_ID: Record<string, ReadingStatus> = {
	"1": "wantToRead",
	"2": "currentlyReading",
	"3": "read",
	"4": "paused",
	"5": "didNotFinish",
	"6": "ignored",
};

export const feedNameFromFeed = (feed: Feed): string =>
	typeof feed.kind === "object"
		? READING_STATUS_NAMES[feed.kind.readingStatus]
		: feed.name;

export const feedNameFromId = (feedId: string, fallback: string): string => {
	const prefix = "status:";
	if (!feedId.startsWith(prefix)) return fallback;
	const status = READING_STATUS_BY_ID[feedId.slice(prefix.length)];
	return status === undefined ? fallback : READING_STATUS_NAMES[status];
};

export const formatRelativeTime = (
	seconds: number,
	nowSeconds: number,
): string => {
	const elapsed = Math.max(1, Math.floor(nowSeconds - seconds));
	if (elapsed < 60) return "just now";
	const minutes = Math.floor(elapsed / 60);
	if (minutes < 60)
		return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
	const days = Math.floor(hours / 24);
	return days === 1 ? "1 day ago" : `${days} days ago`;
};

export const draftFromStatus = (
	status: ShelfSourceStatus,
): ShelfSourceDraft => ({
	source: status.source,
	feedId: status.feedId,
	feedName: feedNameFromId(status.feedId, status.feedName),
	feedWebUrl: status.feedWebUrl,
});

export const groupedFeeds = (
	feeds: readonly Feed[],
): { statuses: Feed[]; lists: Feed[] } => {
	const statusOrder = (feed: Feed): number =>
		typeof feed.kind === "object"
			? Object.keys(READING_STATUS_NAMES).indexOf(feed.kind.readingStatus)
			: Number.MAX_SAFE_INTEGER;
	return {
		statuses: feeds
			.filter((feed) => typeof feed.kind === "object")
			.sort((a, b) => statusOrder(a) - statusOrder(b)),
		lists: feeds.filter((feed) => typeof feed.kind !== "object"),
	};
};

export const orderedFeeds = (feeds: readonly Feed[]): Feed[] => {
	const { statuses, lists } = groupedFeeds(feeds);
	return [...statuses, ...lists];
};

export const draftFromFeed = (
	connection: SourceConnection,
	feed: Feed,
): ShelfSourceDraft => ({
	source: connection.source,
	feedId: feed.id,
	feedName: feedNameFromFeed(feed),
	feedWebUrl: feed.webUrl,
});

export const feedRefOfDraft = (draft: ShelfSourceDraft): SourceFeedRef => ({
	source: draft.source,
	feedId: draft.feedId,
});

export const hasDraftSource = (
	draft: readonly ShelfSourceDraft[],
	source: SourceId,
	feedId: string,
): boolean =>
	draft.some((item) => item.source === source && item.feedId === feedId);

export const addDraftSource = (
	draft: readonly ShelfSourceDraft[],
	source: ShelfSourceDraft,
): ShelfSourceDraft[] =>
	draft.some(
		(item) => item.source === source.source && item.feedId === source.feedId,
	)
		? [...draft]
		: [...draft, source];

/**
 * A draft in the shelf's saved order: the saved sources it keeps, where
 * the shelf has them, then the ones it adds, in the order they were added.
 * Save stores them this way, so the chips keep one order throughout, and a
 * saved source taken off and put back returns to its place.
 */
export const inSavedOrder = (
	saved: readonly ShelfSourceDraft[],
	draft: readonly ShelfSourceDraft[],
): ShelfSourceDraft[] => {
	const savedKeys = new Set(saved.map(draftSourceKey));
	const byKey = new Map(draft.map((item) => [draftSourceKey(item), item]));
	return [
		...saved.flatMap((item) => {
			const kept = byKey.get(draftSourceKey(item));
			return kept === undefined ? [] : [kept];
		}),
		...draft.filter((item) => !savedKeys.has(draftSourceKey(item))),
	];
};

export const removeDraftSource = (
	draft: readonly ShelfSourceDraft[],
	source: SourceId,
	feedId: string,
): ShelfSourceDraft[] =>
	draft.filter((item) => !(item.source === source && item.feedId === feedId));

export const sourcesChanged = (
	baseline: readonly ShelfSourceDraft[],
	draft: readonly ShelfSourceDraft[],
): boolean => {
	if (baseline.length !== draft.length) return true;
	const keys = new Set(baseline.map(draftSourceKey));
	return draft.some((item) => !keys.has(draftSourceKey(item)));
};

export interface ShelfSourceChanges {
	added: ShelfSourceDraft[];
	removed: ShelfSourceDraft[];
}

export const shelfSourceChanges = (
	baseline: readonly ShelfSourceDraft[],
	draft: readonly ShelfSourceDraft[],
): ShelfSourceChanges => {
	const baselineKeys = new Set(baseline.map(draftSourceKey));
	const draftKeys = new Set(draft.map(draftSourceKey));
	return {
		added: draft.filter((item) => !baselineKeys.has(draftSourceKey(item))),
		removed: baseline.filter((item) => !draftKeys.has(draftSourceKey(item))),
	};
};

export interface ShelfSourceCommands {
	removeFromShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<void>;
	addToShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<ShelfSourceStatus>;
}

/** Save's source part: removals first, then additions, in draft order. */
export const saveShelfSourceChanges = async (
	shelfId: string,
	changes: ShelfSourceChanges,
	commands: ShelfSourceCommands,
): Promise<void> => {
	for (const source of changes.removed) {
		await commands.removeFromShelf(shelfId, source.source, source.feedId);
	}
	for (const source of changes.added) {
		await commands.addToShelf(shelfId, source.source, source.feedId);
	}
};

/**
 * Save against the shelf's actual current sources, so a stale edit-mode
 * baseline never re-adds a feed that is already saved.
 */
export const reconcileShelfSources = async (
	shelfId: string,
	current: readonly ShelfSourceDraft[],
	draft: readonly ShelfSourceDraft[],
	commands: ShelfSourceCommands,
): Promise<void> => {
	const changes = shelfSourceChanges(current, draft);
	if (changes.added.length === 0 && changes.removed.length === 0) return;
	await saveShelfSourceChanges(shelfId, changes, commands);
};

/** The feeds a shelf's books come from: its saved feeds, or edit mode's. */
export interface MatchingFeed {
	source: SourceId;
	matchedBookIds: readonly string[];
}

/**
 * The feeds behind a shelf's books as the page shows them: its saved
 * sources, or in Edit Shelf the draft's, each from its saved status or,
 * when new, its prepared snapshot.
 */
export const matchingFeeds = (
	statuses: readonly ShelfSourceStatus[],
	drafts: readonly ShelfSourceDraft[] | null,
	prepared: Readonly<Record<string, PreparedSourceFeed>>,
): MatchingFeed[] => {
	if (drafts === null) return [...statuses];
	return drafts.map((draft) => {
		const saved = statuses.find(
			(status) =>
				status.source === draft.source && status.feedId === draft.feedId,
		);
		return {
			source: draft.source,
			matchedBookIds:
				saved?.matchedBookIds ??
				prepared[draftSourceKey(draft)]?.matchedBookIds ??
				[],
		};
	});
};

/** Every book a shelf's feeds match. */
export const sourceMatchedBookIds = (
	feeds: readonly MatchingFeed[],
): ReadonlySet<string> => new Set(feeds.flatMap((feed) => feed.matchedBookIds));

/**
 * The in-place confirmation of excluding source books from a shelf: what
 * changed, and that the source itself did not.
 */
export const excludeConfirmation = ({
	shelfName,
	count,
	feeds,
}: {
	shelfName: string;
	/** How many books left the shelf. */
	count: number;
	/** The feeds that matched the excluded books. */
	feeds: readonly MatchingFeed[];
}): string => {
	const names = [
		...new Set(feeds.map((feed) => sourceDisplayName(feed.source))),
	];
	const source = names.length === 0 ? "source" : names.join(" and ");
	const lists =
		feeds.length > 1
			? `Your ${source} lists are unchanged.`
			: `Your ${source} list is unchanged.`;
	const what =
		count === 1 ? "Excluded" : `Excluded ${pluralize(count, "book")}`;
	return `${what} from “${shelfName}”. ${lists}`;
};

/** The feeds of `feeds` that match any of `ids`. */
export const feedsMatching = <TFeed extends MatchingFeed>(
	feeds: readonly TFeed[],
	ids: readonly string[],
): TFeed[] =>
	feeds.filter((feed) => ids.some((id) => feed.matchedBookIds.includes(id)));

/** Filter's source row, and an empty shelf's button: what choosing it does. */
export const sourceActionLabel = (hasKey: boolean): string =>
	hasKey ? "Add source…" : "Connect Hardcover…";

export interface ShelfSourceCopyCommands extends ShelfSourceCommands {
	copyToShelf(
		fromShelfId: string,
		toShelfId: string,
	): Promise<ShelfSourceStatus[]>;
}

/**
 * A shelf saved or duplicated from another keeps its sources: its saved
 * feeds are copied in their order, then an unsaved draft's changes (feeds
 * added or taken off in Edit Shelf) apply to the new shelf only.
 */
export const carryShelfSources = async (
	fromShelfId: string,
	toShelfId: string,
	draft: readonly ShelfSourceDraft[] | null,
	commands: ShelfSourceCopyCommands,
): Promise<void> => {
	const copied = (await commands.copyToShelf(fromShelfId, toShelfId)).map(
		draftFromStatus,
	);
	if (draft === null) return;
	await reconcileShelfSources(toShelfId, copied, draft, commands);
};

export interface ShelfSourceCarry {
	/** The shelf whose saved sources are copied. */
	shelfId: string;
	/** Its unsaved Edit Shelf source draft, applied after the copy. */
	draft: ShelfSourceDraft[] | null;
}

/**
 * Which shelf's sources a new shelf keeps: Duplicate… copies the shelf as
 * saved; Save as shelf… from an open shelf copies it with any unsaved
 * source draft; a new empty shelf, or one saved from no shelf, has none.
 */
export const sourcesToCarry = (
	mode:
		| { kind: "new" }
		| { kind: "empty" }
		| { kind: "duplicate"; shelfId: string },
	openShelfId: string | null,
	editing: {
		shelfId: string | null;
		sources: readonly ShelfSourceDraft[] | null;
	},
): ShelfSourceCarry | null => {
	if (mode.kind === "duplicate") return { shelfId: mode.shelfId, draft: null };
	if (mode.kind === "empty" || openShelfId === null) return null;
	return {
		shelfId: openShelfId,
		draft:
			editing.shelfId === openShelfId && editing.sources !== null
				? [...editing.sources]
				: null,
	};
};
