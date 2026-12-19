import { useCallback, useEffect, useRef } from "react";
import type { Feed, SourceConnection, SourceId } from "@/bindings";
import type { FilterSourceMenuModel } from "@/components/organisms/FilterSourcePicker";
import { useOpenProviderKeySettings } from "@/lib/hooks/use-open-provider-key-settings";
import {
	addDraftSource,
	draftFromFeed,
	draftFromStatus,
	draftSourceKey,
	removeDraftSource,
} from "@/lib/shelf-sources";
import {
	initEditingShelfSources,
	setEditingShelfSources,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useBookCache } from "@/stores/library/store";
import { useProviderKeyAvailable } from "@/stores/settings/metadata-providers";
import { useSources } from "@/stores/sources/store";

export const refreshSourceData = () => {
	const session = useShelfSession.getState();
	const shelfId = session.editingShelfId;
	if (shelfId !== null && useSources.getState().loadedShelves[shelfId]) {
		void useSources.getState().loadShelfSources(shelfId, true);
	}
	const baseline = new Set(
		(session.editingSourceBaseline ?? []).map(draftSourceKey),
	);
	for (const draft of session.editingSources ?? []) {
		if (baseline.has(draftSourceKey(draft))) continue;
		if (useSources.getState().fetching[draftSourceKey(draft)]) continue;
		void useSources.getState().prepareFeed(draft.source, draft.feedId, true);
	}
};

/** Loads a shelf's sources and seeds edit mode's source baseline. */
export const useShelfSourceSession = (
	shelfId: string | null,
	editing: boolean,
) => {
	const editingShelfId = useShelfSession((state) => state.editingShelfId);
	const editingSources = useShelfSession((state) => state.editingSources);
	const loaded = useSources((state) =>
		shelfId === null ? false : state.loadedShelves[shelfId] === true,
	);
	const statuses = useSources((state) =>
		shelfId === null ? undefined : state.byShelf[shelfId],
	);
	const generation = useBookCache().generation;
	const previousGeneration = useRef(generation);

	useEffect(() => {
		if (shelfId === null) return;
		void useSources.getState().loadShelfSources(shelfId);
		void useSources.getState().loadConnections();
	}, [shelfId]);

	useEffect(() => {
		if (
			!editing ||
			shelfId === null ||
			editingShelfId !== shelfId ||
			editingSources !== null ||
			!loaded ||
			statuses === undefined
		)
			return;
		initEditingShelfSources(shelfId, statuses.map(draftFromStatus));
	}, [editing, shelfId, editingShelfId, editingSources, loaded, statuses]);

	useEffect(() => {
		if (previousGeneration.current === generation) return;
		previousGeneration.current = generation;
		void useSources.getState().reloadShelfSources();
		refreshSourceData();
	}, [generation]);

	useEffect(() => {
		const onRefresh = () => {
			if (!useShelfSession.getState().editingShelfId) {
				void useSources.getState().reloadShelfSources();
				return;
			}
			refreshSourceData();
		};
		const onVisibility = () => {
			if (document.visibilityState === "visible") onRefresh();
		};
		window.addEventListener("focus", onRefresh);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			window.removeEventListener("focus", onRefresh);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, []);
};

/**
 * Starts edit mode's source snapshot if it was not seeded yet: a quick click
 * on Edit Shelf before the shelf page's source query landed.
 */
export const ensureEditingSources = (shelfId: string): void => {
	const session = useShelfSession.getState();
	if (session.editingShelfId !== shelfId || session.editingSources !== null)
		return;
	const sources = useSources.getState();
	if (sources.loadedShelves[shelfId] !== true) return;
	const statuses = sources.byShelf[shelfId] ?? [];
	initEditingShelfSources(shelfId, statuses.map(draftFromStatus));
};

export const addSourceToDraft = (
	shelfId: string,
	connection: SourceConnection,
	feed: Feed,
): void => {
	if (useShelfSession.getState().editingShelfId !== shelfId) return;
	const draft = draftFromFeed(connection, feed);
	const apply = () => {
		ensureEditingSources(shelfId);
		const session = useShelfSession.getState();
		if (session.editingShelfId !== shelfId) return;
		const current = session.editingSources ?? [];
		const exists = current.some(
			(item) => item.source === draft.source && item.feedId === draft.feedId,
		);
		if (!exists) {
			setEditingShelfSources(shelfId, addDraftSource(current, draft));
		}
		void useSources.getState().prepareFeed(draft.source, draft.feedId);
	};
	const session = useShelfSession.getState();
	const sourceState = useSources.getState();
	if (
		session.editingSources === null &&
		sourceState.loadedShelves[shelfId] !== true
	) {
		void sourceState.loadShelfSources(shelfId).then(apply);
		return;
	}
	apply();
};

export const removeSourceFromDraft = (
	shelfId: string,
	source: SourceId,
	feedId: string,
): void => {
	const session = useShelfSession.getState();
	if (session.editingShelfId !== shelfId) return;
	const current = session.editingSources ?? [];
	setEditingShelfSources(shelfId, removeDraftSource(current, source, feedId));
};

/** The Edit Shelf Filter menu's source submenu model, or none off edit mode. */
export const useShelfSourceMenu = (
	shelfId: string | null,
	enabled: boolean,
): FilterSourceMenuModel | undefined => {
	const connections = useSources((state) => state.connections);
	const connectionsLoading = useSources((state) => state.connectionsLoading);
	const connectionsError = useSources((state) => state.connectionsError);
	const feedsBySource = useSources((state) => state.feedsBySource);
	const feedsLoading = useSources((state) => state.feedsLoading);
	const feedsError = useSources((state) => state.feedsError);
	const fetching = useSources((state) => state.fetching);
	const editingShelfId = useShelfSession((state) => state.editingShelfId);
	const editingSources = useShelfSession((state) => state.editingSources);
	const keyAvailable = useProviderKeyAvailable();
	const openProviderKeySettings = useOpenProviderKeySettings();
	const hasKey = keyAvailable("hardcover");

	const loadConnections = useCallback((force = false) => {
		void useSources.getState().loadConnections(force);
	}, []);
	const loadFeeds = useCallback((source: SourceId, force = false) => {
		void useSources.getState().loadFeeds(source, force);
	}, []);
	const onAddFeed = useCallback(
		(connection: SourceConnection, feed: Feed) => {
			if (shelfId !== null) addSourceToDraft(shelfId, connection, feed);
		},
		[shelfId],
	);
	const onConnect = useCallback(() => {
		openProviderKeySettings();
	}, [openProviderKeySettings]);

	if (!enabled || shelfId === null || editingShelfId !== shelfId)
		return undefined;
	return {
		shelfId,
		added: editingSources ?? [],
		fetchingKeys: Object.keys(fetching).filter((key) => fetching[key]),
		hasKey,
		connections,
		connectionsLoading,
		connectionsError,
		feedsBySource,
		feedsLoading,
		feedsError,
		loadConnections,
		loadFeeds,
		onAddFeed,
		onConnect,
	};
};
