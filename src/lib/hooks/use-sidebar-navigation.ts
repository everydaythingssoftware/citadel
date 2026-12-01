import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	type BookRouteFilters,
	routeFiltersFromSearch,
	shelfInLibrary,
	shelfMatchesRoute,
} from "@/lib/shelves";
import { activeSidebarPosition } from "@/lib/sidebar-navigation";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";

export interface SidebarNavigation {
	pathname: string;
	/** The route's tag/author/series/publisher filter, which a shelf sets. */
	routeFilters: BookRouteFilters;
	/** The open library's shelves, in sidebar order. */
	shelves: SmartShelf[];
	/**
	 * The item showing, by display position (route items, then shelves), or -1.
	 * The sidebar highlights it; ⌃Tab steps from it.
	 */
	activePosition: number;
}

/**
 * The sidebar's items and which one is showing, from the route and the open
 * shelf: what the sidebar draws and the keys that walk it both read.
 */
export const useSidebarNavigation = (): SidebarNavigation => {
	const { pathname, search } = useRouterState({
		select: (state) => state.location,
	});
	const allShelves = useSettings((s) => s.smartShelves);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	const shelves = useMemo(
		() => allShelves.filter((shelf) => shelfInLibrary(shelf.filter, libraryId)),
		[allShelves, libraryId],
	);
	const activeShelfId = useLibraryView((s) => s.activeShelfId);
	const routeFilters = routeFiltersFromSearch(search);
	const openShelfIndex =
		activeShelfId === null
			? null
			: shelves.findIndex(
					(shelf) =>
						shelf.id === activeShelfId &&
						shelfMatchesRoute(shelf.filter, routeFilters),
				);
	return {
		pathname,
		routeFilters,
		shelves,
		activePosition: activeSidebarPosition({ pathname, openShelfIndex }),
	};
};
