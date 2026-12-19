import { useCallback, useEffect } from "react";
import type { Feed, SourceConnection, SourceId } from "@/bindings";
import type { FilterSourceMenuModel } from "@/components/organisms/FilterSourcePicker";
import { useOpenProviderKeySettings } from "@/lib/hooks/use-open-provider-key-settings";
import {
	addDraftSource,
	draftFromFeed,
	draftFromStatus,
	removeDraftSource,
} from "@/lib/shelf-sources";
import {
	initEditingShelfSources,
	setEditingShelfSources,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useProviderKeyAvailable } from "@/stores/settings/metadata-providers";
import { useSources } from "@/stores/sources/store";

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
};

/**
 * Starts edit mode's source snapshot if it was not seeded yet: a quick click
 * on Edit Shelf before the shelf page's source query landed.
 */
export const ensureEditingSources = (shelfId: string): void => {
	const session = useShelfSession.getState();
	if (session.editingShelfId !== shelfId || session.editingSources !== null)
		return;
	const statuses = useSources.getState().byShelf[shelfId] ?? [];
	initEditingShelfSources(shelfId, statuses.map(draftFromStatus));
};

export const addSourceToDraft = (
	shelfId: string,
	connection: SourceConnection,
	feed: Feed,
): void => {
	ensureEditingSources(shelfId);
	const current = useShelfSession.getState().editingSources ?? [];
	setEditingShelfSources(
		shelfId,
		addDraftSource(current, draftFromFeed(connection, feed)),
	);
};

export const removeSourceFromDraft = (
	shelfId: string,
	source: SourceId,
	feedId: string,
): void => {
	ensureEditingSources(shelfId);
	const current = useShelfSession.getState().editingSources ?? [];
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
