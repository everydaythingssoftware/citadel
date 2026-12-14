import type { BookPageMatch, SubjectNames } from "@/lib/book-page";
import { bookPageTitle } from "@/lib/book-page";
import type { BrowserSessionState } from "@/lib/hooks/use-browser-session";
import type { Option } from "@/lib/option";
import type { SmartShelf } from "@/lib/platform/settings/types";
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

/** What a subject's page is called before its name is known. */
const SUBJECT_TITLE = {
	author: "Author",
	series: "Series",
	tag: "Tag",
	publisher: "Publisher",
	shelf: "Shelf",
} as const;

/**
 * Title owned by the root layout for the current route: the section's name on
 * a list page, a book page's place, its subject's or shelf's name. Returns
 * `undefined` for routes that load and set their own title (such as a book
 * page).
 */
export const routeDocumentTitle = (
	pathname: string,
	bookPage: BookPageMatch,
	names: SubjectNames,
	shelf: Option<SmartShelf>,
): string | null | undefined => {
	if (pathname.startsWith("/books/")) return undefined;
	if (pathname.startsWith("/settings")) return "Settings";
	if (bookPage.kind === "page") {
		const title = bookPageTitle(bookPage.place, names, shelf);
		if (bookPage.place.kind === "allBooks")
			return SIDEBAR_ROUTES.allBooks.label;
		if (title.kind === "named") return title.name;
		return bookPage.place.kind === "shelf"
			? SUBJECT_TITLE.shelf
			: SUBJECT_TITLE[bookPage.place.kind];
	}
	if (bookPage.kind === "invalid") return SUBJECT_TITLE[bookPage.subject];
	const section = Object.values(SIDEBAR_ROUTES).find(
		(route) => route.path !== "/" && route.path === pathname,
	);
	if (section !== undefined) return section.label;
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
