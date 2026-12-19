import { create } from "zustand";
import type {
	Feed,
	ShelfSourceStatus,
	SourceConnection,
	SourceId,
} from "@/bindings";
import { sources as sourcesService } from "@/lib/services/sources";

interface SourcesState {
	connections: SourceConnection[];
	connectionsLoaded: boolean;
	connectionsLoading: boolean;
	connectionsError: string | null;
	feedsBySource: Readonly<Record<string, Feed[]>>;
	feedsLoading: string | null;
	feedsError: string | null;
	byShelf: Readonly<Record<string, ShelfSourceStatus[]>>;
	loadedShelves: Readonly<Record<string, boolean>>;
	loadConnections: (force?: boolean) => Promise<void>;
	loadFeeds: (source: SourceId, force?: boolean) => Promise<void>;
	loadShelfSources: (shelfId: string, force?: boolean) => Promise<void>;
	refreshShelfSource: (source: SourceId, feedId: string) => Promise<void>;
}

const message = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

export const useSources = create<SourcesState>((set, get) => ({
	connections: [],
	connectionsLoaded: false,
	connectionsLoading: false,
	connectionsError: null,
	feedsBySource: {},
	feedsLoading: null,
	feedsError: null,
	byShelf: {},
	loadedShelves: {},

	loadConnections: async (force = false) => {
		const state = get();
		if (state.connectionsLoading) return;
		if (state.connectionsLoaded && !force) return;
		set({ connectionsLoading: true, connectionsError: null });
		try {
			const connections = await sourcesService.connections();
			set({
				connections,
				connectionsLoaded: true,
				connectionsLoading: false,
				connectionsError: null,
			});
		} catch (error) {
			set({
				connectionsLoading: false,
				connectionsError: message(error),
			});
		}
	},

	loadFeeds: async (source, force = false) => {
		if (!force && get().feedsBySource[source] !== undefined) return;
		set({ feedsLoading: source, feedsError: null });
		try {
			const feeds = await sourcesService.feeds(source);
			set((state) => ({
				feedsBySource: { ...state.feedsBySource, [source]: feeds },
				feedsLoading: state.feedsLoading === source ? null : state.feedsLoading,
				feedsError: null,
			}));
		} catch (error) {
			set((state) => ({
				feedsLoading: state.feedsLoading === source ? null : state.feedsLoading,
				feedsError: message(error),
			}));
		}
	},

	loadShelfSources: async (shelfId, force = false) => {
		if (!force && get().loadedShelves[shelfId] === true) return;
		try {
			const statuses = await sourcesService.shelfSources(shelfId);
			set((state) => ({
				byShelf: { ...state.byShelf, [shelfId]: statuses },
				loadedShelves: { ...state.loadedShelves, [shelfId]: true },
			}));
		} catch (error) {
			set({ connectionsError: message(error) });
		}
	},

	refreshShelfSource: async (source, feedId) => {
		await sourcesService.refresh(source, feedId);
		const shelves = Object.entries(get().byShelf)
			.filter(([, statuses]) =>
				statuses.some(
					(status) => status.source === source && status.feedId === feedId,
				),
			)
			.map(([shelfId]) => shelfId);
		await Promise.all(
			shelves.map((shelfId) => get().loadShelfSources(shelfId, true)),
		);
	},
}));
