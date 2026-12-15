import type { BrowserSessionState } from "@/lib/hooks/use-browser-session";
import { isBooksPath } from "@/lib/navigation/place-routes";
import { isShelfPath } from "@/lib/navigation/shelf-routes";
import {
	type BookRouteFilters,
	type RoutePlace,
	routePlace,
} from "@/lib/shelves";
import { SIDEBAR_ROUTES } from "@/lib/sidebar-navigation";

export const APP_TITLE = "Citadel";

/**
 * Returns the trimmed page title, or "Citadel" when there is no page-specific
 * title.
 */
export const formatDocumentTitle = (pageTitle?: string | null): string => {
	const trimmed = pageTitle?.trim();
	return trimmed || APP_TITLE;
};

export interface RouteTitleNames {
	authors: readonly { id: string; name: string }[];
	series: readonly { id: number; name: string }[];
	tags: readonly { id: number; name: string }[] | null;
	publishers: readonly { id: number; name: string }[] | null;
	openShelfName?: string | null;
}

const placeTitle = (place: RoutePlace, names: RouteTitleNames): string => {
	switch (place.kind) {
		case "author":
			return (
				names.authors.find((author) => author.id === place.id)?.name ?? "Author"
			);
		case "series":
			return (
				names.series.find((series) => series.id === place.id)?.name ?? "Series"
			);
		case "tag":
			return names.tags?.find((tag) => tag.id === place.id)?.name ?? "Tag";
		case "publisher":
			return (
				names.publishers?.find((publisher) => publisher.id === place.id)
					?.name ?? "Publisher"
			);
	}
};

/**
 * Title owned by the root layout for the current route. Returns `undefined`
 * for routes that load and set their own title (such as a book page). A
 * books page is named by its open shelf, else its place (an author's,
 * series', tag's or publisher's own page), else All Books: a filter alone
 * never names it.
 */
export const routeDocumentTitle = (
	pathname: string,
	routeFilters: BookRouteFilters,
	names: RouteTitleNames,
): string | null | undefined => {
	if (pathname.startsWith("/books/")) return undefined;
	if (pathname.startsWith("/settings")) return "Settings";
	const section = Object.values(SIDEBAR_ROUTES).find(
		(route) => route.path !== "/" && route.path === pathname,
	);
	if (section !== undefined) return section.label;
	if (isBooksPath(pathname)) {
		if (isShelfPath(pathname) && names.openShelfName)
			return names.openShelfName;
		const place = routePlace(routeFilters);
		return place === undefined
			? SIDEBAR_ROUTES.allBooks.label
			: placeTitle(place, names);
	}
	return null;
};

/**
 * Title owned by the browser gate before the library router mounts. Returns
 * `undefined` when a child screen (setup flow or the signed-in library) owns
 * the title instead.
 */
export const browserGateDocumentTitle = (
	state: BrowserSessionState,
	hasControls: boolean,
): string | null | undefined => {
	switch (state.status) {
		case "checking":
		case "unreachable":
		case "unwell":
		case "wrongAddress":
			return null;
		case "needsAdministrator":
			return "Set up Citadel";
		case "signedOut":
			return "Sign in to Citadel";
		case "signedIn": {
			const { session, setup } = state;
			if (
				session.administrator &&
				(!setup.libraryConfigured || !setup.libraryAvailable)
			)
				return undefined;
			if (!session.libraryAccess || !hasControls) return null;
			return undefined;
		}
	}
};
