import type { BrowserSessionState } from "@/lib/hooks/use-browser-session";
import type { BookRouteFilters } from "@/lib/shelves";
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

/**
 * Title owned by the root layout for the current route. Returns `undefined`
 * for routes that load and set their own title (such as a book page).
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
	if (pathname === "/") {
		if (names.openShelfName) return names.openShelfName;
		if (routeFilters.author_id !== undefined) {
			return (
				names.authors.find((author) => author.id === routeFilters.author_id)
					?.name ?? "Author"
			);
		}
		if (routeFilters.series_id !== undefined) {
			return (
				names.series.find((series) => series.id === routeFilters.series_id)
					?.name ?? "Series"
			);
		}
		if (routeFilters.tag_id !== undefined) {
			return (
				names.tags?.find((tag) => tag.id === routeFilters.tag_id)?.name ?? "Tag"
			);
		}
		if (routeFilters.publisher_id !== undefined) {
			return (
				names.publishers?.find(
					(publisher) => publisher.id === routeFilters.publisher_id,
				)?.name ?? "Publisher"
			);
		}
		return SIDEBAR_ROUTES.allBooks.label;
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
