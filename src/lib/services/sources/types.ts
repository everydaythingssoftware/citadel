import type {
	Feed,
	ShelfSourceStatus,
	SourceConnection,
	SourceId,
	SourceSnapshot,
} from "@/bindings";

export type {
	Feed,
	ShelfSourceStatus,
	SourceConnection,
	SourceId,
	SourceSnapshot,
};

export interface Sources {
	connections(): Promise<SourceConnection[]>;
	feeds(source: SourceId): Promise<Feed[]>;
	shelfSources(shelfId: string): Promise<ShelfSourceStatus[]>;
	addToShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<ShelfSourceStatus>;
	removeFromShelf(
		shelfId: string,
		source: SourceId,
		feedId: string,
	): Promise<void>;
	refresh(source: SourceId, feedId: string): Promise<SourceSnapshot>;
}
