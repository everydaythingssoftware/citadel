import type {
	Feed,
	ShelfSourceStatus,
	SourceConnection,
	SourceId,
} from "@/bindings";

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

export const sourceFeedLabel = (source: SourceId, feedName: string): string =>
	`${sourceDisplayName(source)} · ${feedName}`;

export const formatRelativeTime = (
	seconds: number,
	nowSeconds: number,
): string => {
	const elapsed = Math.max(1, Math.floor(nowSeconds - seconds));
	if (elapsed < 60) return "just now";
	const minutes = Math.floor(elapsed / 60);
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} h ago`;
	const days = Math.floor(hours / 24);
	return `${days} d ago`;
};

export const draftFromStatus = (
	status: ShelfSourceStatus,
): ShelfSourceDraft => ({
	source: status.source,
	feedId: status.feedId,
	feedName: status.feedName,
	feedWebUrl: status.feedWebUrl,
});

export const orderedFeeds = (feeds: readonly Feed[]): Feed[] => {
	const statuses = feeds.filter((feed) => typeof feed.kind === "object");
	const lists = feeds.filter((feed) => typeof feed.kind !== "object");
	return [...statuses, ...lists];
};

export const draftFromFeed = (
	connection: SourceConnection,
	feed: Feed,
): ShelfSourceDraft => ({
	source: connection.source,
	feedId: feed.id,
	feedName: feed.name,
	feedWebUrl: feed.webUrl,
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
