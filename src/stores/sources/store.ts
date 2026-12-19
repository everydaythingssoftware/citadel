import { create } from "zustand";
import type {
	Feed,
	PreparedSourceFeed,
	ShelfSourceStatus,
	SourceConnection,
	SourceId,
} from "@/bindings";
import { sources as sourcesService } from "@/lib/services/sources";
import { type ShelfSourceDraft, sourceKey } from "@/lib/shelf-sources";
import { useLibraryStore } from "@/stores/library/store";

const feedKey = (source: SourceId, feedId: string) => sourceKey(source, feedId);

const without = <TValue>(
	record: Readonly<Record<string, TValue>>,
	key: string,
): Record<string, TValue> => {
	const next = { ...record };
	delete next[key];
	return next;
};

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
	prepared: Readonly<Record<string, PreparedSourceFeed>>;
	prepareErrors: Readonly<Record<string, string>>;
	fetching: Readonly<Record<string, boolean>>;
	/** Sources a shelf is saving in the background, shown as if saved. */
	savingSources: Readonly<Record<string, readonly ShelfSourceDraft[]>>;
	/**
	 * Saves a shelf's sources in the background: the shelf shows `drafts`
	 * at once, and saves run one after another. Resolves when saved.
	 */
	saveShelfSources: (
		shelfId: string,
		drafts: readonly ShelfSourceDraft[],
		save: () => Promise<void>,
	) => Promise<void>;
	loadConnections: (force?: boolean) => Promise<void>;
	loadFeeds: (source: SourceId, force?: boolean) => Promise<void>;
	prepareFeed: (
		source: SourceId,
		feedId: string,
		silent?: boolean,
	) => Promise<PreparedSourceFeed | null>;
	reloadShelfSourcesFor: (source: SourceId, feedId: string) => Promise<void>;
	loadShelfSources: (shelfId: string, force?: boolean) => Promise<void>;
	reloadShelfSources: () => Promise<void>;
	refreshShelfSource: (source: SourceId, feedId: string) => Promise<void>;
}

const message = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

let connectionsInFlight = false;
let savingChain: Promise<void> = Promise.resolve();
const feedsInFlight = new Set<string>();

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
	prepared: {},
	prepareErrors: {},
	fetching: {},
	savingSources: {},

	saveShelfSources: (shelfId, drafts, save) => {
		set((state) => ({
			savingSources: { ...state.savingSources, [shelfId]: drafts },
		}));
		const run = savingChain.then(save);
		savingChain = run.catch(() => undefined);
		return run.finally(() => {
			set((state) =>
				state.savingSources[shelfId] === drafts
					? { savingSources: without(state.savingSources, shelfId) }
					: {},
			);
			useLibraryStore.getState().actions.invalidateBooks();
		});
	},

	loadConnections: async (force = false) => {
		const state = get();
		if (connectionsInFlight) return;
		if (state.connectionsLoaded && !force) return;
		// With connections already known, refresh them without a loading state.
		const quiet = state.connectionsLoaded;
		connectionsInFlight = true;
		if (!quiet) set({ connectionsLoading: true, connectionsError: null });
		try {
			const connections = await sourcesService.connections();
			set({
				connections,
				connectionsLoaded: true,
				connectionsLoading: false,
				connectionsError: null,
			});
			for (const connection of connections) {
				if (!connection.needsReentry) void get().loadFeeds(connection.source);
			}
		} catch (error) {
			set(
				quiet
					? { connectionsLoading: false }
					: { connectionsLoading: false, connectionsError: message(error) },
			);
		} finally {
			connectionsInFlight = false;
		}
	},

	loadFeeds: async (source, force = false) => {
		const cached = get().feedsBySource[source] !== undefined;
		if (!force && cached) return;
		if (feedsInFlight.has(source)) return;
		// Feeds already shown stay up while they refresh in the background.
		feedsInFlight.add(source);
		if (!cached) set({ feedsLoading: source, feedsError: null });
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
				...(cached ? {} : { feedsError: message(error) }),
			}));
		} finally {
			feedsInFlight.delete(source);
		}
	},

	prepareFeed: async (source, feedId, silent = false) => {
		const key = feedKey(source, feedId);
		set((state) => ({
			...(silent ? {} : { fetching: { ...state.fetching, [key]: true } }),
			prepareErrors: without(state.prepareErrors, key),
		}));
		try {
			const previous = get().prepared[key];
			const prepared = await sourcesService.prepareFeed(source, feedId);
			set((state) => ({
				prepared: { ...state.prepared, [key]: prepared },
				fetching: silent ? state.fetching : without(state.fetching, key),
				prepareErrors: silent
					? state.prepareErrors
					: without(state.prepareErrors, key),
			}));
			if (JSON.stringify(previous) !== JSON.stringify(prepared)) {
				useLibraryStore.getState().actions.invalidateBooks();
			}
			await get().reloadShelfSourcesFor(source, feedId);
			return prepared;
		} catch (error) {
			set((state) => ({
				fetching: silent ? state.fetching : without(state.fetching, key),
				prepareErrors: { ...state.prepareErrors, [key]: message(error) },
			}));
			return null;
		}
	},

	reloadShelfSourcesFor: async (source, feedId) => {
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

	reloadShelfSources: async () => {
		const shelfIds = Object.entries(get().loadedShelves)
			.filter(([, loaded]) => loaded)
			.map(([shelfId]) => shelfId);
		await Promise.all(
			shelfIds.map((shelfId) => get().loadShelfSources(shelfId, true)),
		);
	},

	refreshShelfSource: async (source, feedId) => {
		const key = feedKey(source, feedId);
		set((state) => ({ fetching: { ...state.fetching, [key]: true } }));
		try {
			await sourcesService.refresh(source, feedId);
			useLibraryStore.getState().actions.invalidateBooks();
			await get().reloadShelfSourcesFor(source, feedId);
		} finally {
			set((state) => ({ fetching: without(state.fetching, key) }));
		}
	},
}));
