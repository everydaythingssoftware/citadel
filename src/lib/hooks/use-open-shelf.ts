import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { none, type Option, some } from "@/lib/option";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	routeFiltersFromSearch,
	shelfEdited,
	shelfHoldsPlace,
} from "@/lib/shelves";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";

export interface OpenShelf {
	shelf: SmartShelf;
	/** The page shows something other than the shelf as saved. */
	edited: boolean;
}

/** The shelf the window shows, if any, and whether it has been changed. */
export const useOpenShelf = (): Option<OpenShelf> => {
	const { pathname, search } = useRouterState({
		select: (state) => state.location,
	});
	const activeShelfId = useLibraryView((s) => s.activeShelfId);
	const query = useLibraryView((s) => s.query);
	const sortOrder = useLibraryView((s) => s.sortOrder);
	const hideRead = useLibraryView((s) => s.hideRead);
	const languages = useLibraryView((s) => s.languages);
	const formats = useLibraryView((s) => s.formats);
	const sequence = useLibraryView((s) => s.sequence);
	const readState = useLibraryView((s) => s.readState);
	const shelves = useSettings((s) => s.smartShelves);
	return useMemo(() => {
		if (activeShelfId === null || pathname !== "/") return none();
		const shelf = shelves.find((candidate) => candidate.id === activeShelfId);
		const route = routeFiltersFromSearch(search);
		if (shelf === undefined || !shelfHoldsPlace(shelf.filter, route))
			return none();
		return some({
			shelf,
			edited: shelfEdited(shelf.filter, {
				query,
				sortOrder,
				hideRead,
				languages,
				formats,
				sequence,
				readState,
				route,
			}),
		});
	}, [
		activeShelfId,
		pathname,
		search,
		shelves,
		query,
		sortOrder,
		hideRead,
		languages,
		formats,
		sequence,
		readState,
	]);
};
