import { useEffect } from "react";
import { formatDocumentTitle, routeDocumentTitle } from "@/lib/document-title";
import { useSidebarNavigation } from "@/lib/hooks/use-sidebar-model";
import { SIDEBAR_ROUTE_IDS } from "@/lib/sidebar-navigation";
import {
	useAuthors,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";

/**
 * Sets `document.title` for the current view. Passing `undefined` leaves the
 * title untouched so a child view can own it without parent effects clobbering
 * it; passing `null` or an empty string resets it to `"Citadel"`.
 */
export const useDocumentTitle = (
	pageTitle: string | null | undefined,
): void => {
	useEffect(() => {
		if (pageTitle === undefined) return;
		document.title = formatDocumentTitle(pageTitle);
	}, [pageTitle]);
};

/** Keeps `document.title` in sync with the active library route or shelf. */
export const useRouteDocumentTitle = (): void => {
	const { pathname, routeFilters, shelves, activePosition } =
		useSidebarNavigation();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	const shelfIndex = activePosition - SIDEBAR_ROUTE_IDS.length;
	const openShelfName =
		shelfIndex >= 0 ? (shelves[shelfIndex]?.name ?? null) : null;
	useDocumentTitle(
		routeDocumentTitle(pathname, routeFilters, {
			authors,
			series,
			tags,
			publishers,
			openShelfName,
		}),
	);
};
