import { none, type Option, some } from "@/lib/option";
import {
	type BookRouteFilters,
	cleanRoute,
	hasRouteFilters,
} from "@/lib/shelves";

/**
 * A shelf's own page has its own address: /shelves/<id>. Its identity lives
 * in the path, never in the search params; the search params hold only the
 * View filters laid over it, never the shelf's own rules.
 */
const SHELF_PATH = /^\/shelves\/([^/]+)\/?$/;

/** The path of a shelf's own page. */
export const shelfPath = (shelfId: string): string =>
	`/shelves/${encodeURIComponent(shelfId)}`;

/** The shelf id a path is about, if it is a shelf's own page. */
export const shelfIdAtPath = (pathname: string): Option<string> => {
	const match = SHELF_PATH.exec(pathname);
	const param = match?.[1];
	if (param === undefined) return none();
	try {
		const id = decodeURIComponent(param);
		return id === "" ? none() : some(id);
	} catch {
		return none();
	}
};

export const isShelfPath = (pathname: string): boolean =>
	shelfIdAtPath(pathname).isSome;

/**
 * The search params for a shelf page: its View filters, cleaned so no View
 * filters means no query string at all.
 */
export const shelfViewSearch = (route: BookRouteFilters): BookRouteFilters =>
	hasRouteFilters(route) ? cleanRoute(route) : {};

/** Router options that open a shelf's page, with its View filters. */
export const shelfNavigation = (
	shelfId: string,
	search: BookRouteFilters = {},
) => ({
	to: "/shelves/$shelfId" as const,
	params: { shelfId },
	search: shelfViewSearch(search),
});

export type ShelfRouteState = "all" | "waiting" | "missing" | "found";

/** Whether a path's shelf can be shown yet, is missing, or is no shelf path. */
export const shelfRouteState = (
	shelfId: string | undefined,
	shelvesLoaded: boolean,
	shelfIds: readonly string[],
): ShelfRouteState => {
	if (shelfId === undefined) return "all";
	if (!shelvesLoaded) return "waiting";
	return shelfIds.includes(shelfId) ? "found" : "missing";
};
