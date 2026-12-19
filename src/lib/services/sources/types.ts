import type {
	Feed,
	PreparedSourceFeed,
	ShelfSourceStatus,
	SourceConnection,
	SourceFeedRef,
	SourceId,
	SourceSnapshot,
} from "@/bindings";

export type {
	Feed,
	PreparedSourceFeed,
	ShelfSourceStatus,
	SourceConnection,
	SourceFeedRef,
	SourceId,
	SourceSnapshot,
};

export interface Sources {
	connections(): Promise<SourceConnection[]>;
	feeds(source: SourceId): Promise<Feed[]>;
	prepareFeed(source: SourceId, feedId: string): Promise<PreparedSourceFeed>;
	shelfSources(shelfId: string): Promise<ShelfSourceStatus[]>;
	addToShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<ShelfSourceStatus>;
	/**
	 * Links `toShelfId` to every feed `fromShelfId` uses, in its order,
	 * reusing the snapshots: a shelf saved or duplicated from another.
	 */
	copyToShelf(
		fromShelfId: string,
		toShelfId: string,
	): Promise<ShelfSourceStatus[]>;
	removeFromShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<void>;
	refresh(source: SourceId, feedId: string): Promise<SourceSnapshot>;
}
