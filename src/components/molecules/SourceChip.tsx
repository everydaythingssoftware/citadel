import { useState } from "react";
import { useNow } from "@/lib/hooks/use-now";
import { removeSourceFromDraft } from "@/lib/hooks/use-shelf-sources";
import { useOpenProviderKeySettings } from "@/lib/hooks/use-open-provider-key-settings";
import {
	feedNameFromId,
	sourceKey,
	type ShelfSourceDraft,
} from "@/lib/shelf-sources";
import { useSources } from "@/stores/sources/store";
import {
	SourceChipView,
	type SourcePopoverActions,
	type SourcePopoverModel,
} from "./SourceChipView";

interface SourceChipProps {
	shelfId: string;
	draft: ShelfSourceDraft;
	phone: boolean;
	/** A row of the folded "N more" list, as filter chips are there. */
	row?: boolean;
}

/**
 * A shelf source's chip in Edit Shelf, wired to its server snapshot, draft
 * preparation, manual refresh and draft removal.
 */
export const SourceChip = ({
	shelfId,
	draft,
	phone,
	row = false,
}: SourceChipProps) => {
	const [open, setOpen] = useState(false);
	const [refreshError, setRefreshError] = useState<string | null>(null);
	const now = useNow(30_000);
	const key = sourceKey(draft.source, draft.feedId);
	const status = useSources((state) =>
		state.byShelf[shelfId]?.find(
			(item) => item.source === draft.source && item.feedId === draft.feedId,
		),
	);
	const prepared = useSources((state) => state.prepared[key]);
	const prepareError = useSources((state) => state.prepareErrors[key] ?? null);
	const loading = useSources((state) => state.fetching[key] === true);
	const connection = useSources((state) =>
		state.connections.find((item) => item.source === draft.source),
	);
	const openProviderKeySettings = useOpenProviderKeySettings();
	const saved = status !== undefined;
	const snapshot = status ?? prepared;

	const model: SourcePopoverModel = {
		source: draft.source,
		feedName: feedNameFromId(
			draft.feedId,
			snapshot?.feedName ?? draft.feedName,
		),
		feedWebUrl:
			snapshot?.feedWebUrl ?? draft.feedWebUrl ?? prepared?.feedWebUrl ?? null,
		accountName: connection?.accountName ?? null,
		fetchedAt: snapshot?.fetchedAt ?? null,
		status: snapshot?.status ?? null,
		errorMessage: snapshot?.errorMessage ?? null,
		prepareError,
		unmatched: snapshot?.unmatchedEntries ?? [],
		loading,
		refreshing: false,
		refreshError,
		now: Math.floor(now.getTime() / 1000),
	};

	const failRefresh = (error: unknown) => {
		setRefreshError(error instanceof Error ? error.message : String(error));
	};
	const refresh = () => {
		if (loading) return;
		setRefreshError(null);
		if (saved) {
			void useSources
				.getState()
				.refreshShelfSource(draft.source, draft.feedId)
				.catch(failRefresh);
			return;
		}
		void useSources.getState().prepareFeed(draft.source, draft.feedId);
	};
	const actions: SourcePopoverActions = {
		onRefresh: refresh,
		onRetry: refresh,
		onReplaceKey: () => {
			setOpen(false);
			openProviderKeySettings();
		},
		onRemove: () => {
			removeSourceFromDraft(shelfId, draft.source, draft.feedId);
			setOpen(false);
		},
	};

	return (
		<SourceChipView
			model={model}
			actions={actions}
			open={open}
			onOpenChange={(next) => {
				setRefreshError(null);
				setOpen(next);
			}}
			phone={phone}
			row={row}
		/>
	);
};
