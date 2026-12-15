import { useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { shelfIdAtPath } from "@/lib/navigation/shelf-routes";
import { none, type Option, some } from "@/lib/option";
import type { SmartShelf } from "@/lib/platform/settings/types";
import { shelfEdited } from "@/lib/shelves";
import { useShelfSession } from "@/stores/library-view/shelf-session";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";

export interface OpenShelf {
	shelf: SmartShelf;
	/** The Edit Shelf draft shows something other than the shelf as saved. */
	edited: boolean;
}

/** The shelf the window shows, from the shelf path, if any. */
export const useOpenShelf = (): Option<OpenShelf> => {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const shelves = useSettings((s) => s.smartShelves);
	const editingShelfId = useShelfSession((s) => s.editingShelfId);
	const editingDraft = useShelfSession((s) => s.editingDraft);
	const setActiveShelfId = useLibraryView((s) => s.setActiveShelfId);
	const shelfId = shelfIdAtPath(pathname);
	const shelfIdValue = shelfId.isSome ? shelfId.value : null;
	useEffect(() => {
		setActiveShelfId(shelfIdValue);
	}, [shelfIdValue, setActiveShelfId]);
	return useMemo(() => {
		if (shelfIdValue === null) return none();
		const shelf = shelves.find((candidate) => candidate.id === shelfIdValue);
		if (shelf === undefined) return none();
		const draft =
			editingShelfId === shelf.id && editingDraft?.shelfId === shelf.id
				? editingDraft
				: null;
		const edited = draft !== null && shelfEdited(shelf.filter, draft.shown);
		return some({ shelf, edited });
	}, [shelfIdValue, shelves, editingShelfId, editingDraft]);
};
