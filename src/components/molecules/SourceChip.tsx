import { useState } from "react";
import { useNow } from "@/lib/hooks/use-now";
import { removeSourceFromDraft } from "@/lib/hooks/use-shelf-sources";
import { useOpenProviderKeySettings } from "@/lib/hooks/use-open-provider-key-settings";
import type { ShelfSourceDraft } from "@/lib/shelf-sources";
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
}

/**
 * A shelf source's chip in Edit Shelf, wired to its server snapshot, manual
 * refresh and draft removal.
 */
export const SourceChip = ({ shelfId, draft, phone }: SourceChipProps) => {
	const [open, setOpen] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	const [refreshError, setRefreshError] = useState<string | null>(null);
	const now = useNow(30_000);
	const status = useSources((state) =>
		state.byShelf[shelfId]?.find(
			(item) => item.source === draft.source && item.feedId === draft.feedId,
		),
	);
	const connection = useSources((state) =>
		state.connections.find((item) => item.source === draft.source),
	);
	const openProviderKeySettings = useOpenProviderKeySettings();

	const model: SourcePopoverModel = {
		source: draft.source,
		feedName: draft.feedName,
		feedWebUrl: draft.feedWebUrl ?? status?.feedWebUrl ?? null,
		accountName: connection?.accountName ?? null,
		fetchedAt: status?.fetchedAt ?? null,
		status: status?.status ?? null,
		errorMessage: status?.errorMessage ?? null,
		unmatched: status?.unmatchedEntries ?? [],
		refreshing,
		refreshError,
		now: Math.floor(now.getTime() / 1000),
	};

	const actions: SourcePopoverActions = {
		onRefresh: () => {
			if (refreshing) return;
			setRefreshing(true);
			setRefreshError(null);
			void useSources
				.getState()
				.refreshShelfSource(draft.source, draft.feedId)
				.catch((error: unknown) => {
					setRefreshError(
						error instanceof Error ? error.message : String(error),
					);
				})
				.finally(() => setRefreshing(false));
		},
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
		/>
	);
};
