import type { SmartShelfFilter } from "@/lib/platform/settings/types";

/** The Books route's deep-link filters (its search params). */
export interface BookRouteFilters {
	author_id?: string;
	series_id?: number;
	tag_id?: number;
	publisher_id?: number;
}

export const hasRouteFilters = (route: BookRouteFilters): boolean =>
	route.author_id !== undefined ||
	route.series_id !== undefined ||
	route.tag_id !== undefined ||
	route.publisher_id !== undefined;

/** The deep-link part of a shelf, as route search params for opening it. */
export const shelfRouteFilters = (
	filter: SmartShelfFilter,
): BookRouteFilters => ({
	...(filter.authorId !== undefined && { author_id: filter.authorId }),
	...(filter.seriesId !== undefined && { series_id: filter.seriesId }),
	...(filter.tagId !== undefined && { tag_id: filter.tagId }),
	...(filter.publisherId !== undefined && { publisher_id: filter.publisherId }),
});

/**
 * The deep-link filters of the current view, as shelf filter fields. Ids are
 * library-local, so a shelf with any of them is scoped to `libraryId`.
 */
export const routeFiltersToShelf = (
	route: BookRouteFilters,
	libraryId: string | undefined,
): Pick<
	SmartShelfFilter,
	"authorId" | "seriesId" | "tagId" | "publisherId" | "libraryId"
> => ({
	...(route.author_id !== undefined && { authorId: route.author_id }),
	...(route.series_id !== undefined && { seriesId: route.series_id }),
	...(route.tag_id !== undefined && { tagId: route.tag_id }),
	...(route.publisher_id !== undefined && { publisherId: route.publisher_id }),
	...(hasRouteFilters(route) && libraryId !== undefined && { libraryId }),
});

/** Whether a shelf belongs in this library; shelves without ids are global. */
export const shelfInLibrary = (
	filter: SmartShelfFilter,
	libraryId: string | undefined,
): boolean => filter.libraryId === undefined || filter.libraryId === libraryId;

/** Whether the current route shows exactly the shelf's deep-link filters. */
export const shelfMatchesRoute = (
	filter: SmartShelfFilter,
	route: BookRouteFilters,
): boolean =>
	filter.authorId === route.author_id &&
	filter.seriesId === route.series_id &&
	filter.tagId === route.tag_id &&
	filter.publisherId === route.publisher_id;

/** Read the route's filters out of an untyped search object. */
export const routeFiltersFromSearch = (search: unknown): BookRouteFilters => {
	const raw = (search ?? {}) as Record<string, unknown>;
	return {
		...(typeof raw.author_id === "string" && { author_id: raw.author_id }),
		...(typeof raw.series_id === "number" && { series_id: raw.series_id }),
		...(typeof raw.tag_id === "number" && { tag_id: raw.tag_id }),
		...(typeof raw.publisher_id === "number" && {
			publisher_id: raw.publisher_id,
		}),
	};
};

/**
 * Whether the route shows the shelf's place: the author or series it was
 * saved in, or neither. Its tag and publisher may differ: those are edits.
 */
export const shelfHoldsPlace = (
	filter: SmartShelfFilter,
	route: BookRouteFilters,
): boolean =>
	filter.authorId === route.author_id && filter.seriesId === route.series_id;

/**
 * Whether landing on a route with deep-link filters should clear the text
 * query ("those books in one click"). Not while a shelf is open in its own
 * place: a filter added or removed there edits the shelf, query and all.
 */
export const deepLinkClearsQuery = (
	route: BookRouteFilters,
	activeShelf: SmartShelfFilter | undefined,
): boolean =>
	hasRouteFilters(route) &&
	!(activeShelf !== undefined && shelfHoldsPlace(activeShelf, route));

/**
 * Whether the window has left the open shelf: gone to another page, or to
 * another place. Changing its filters, search or sort only edits it.
 */
export const shelfLeftRoute = (
	pathname: string,
	route: BookRouteFilters,
	activeShelf: SmartShelfFilter | undefined,
): boolean =>
	activeShelf !== undefined &&
	(pathname !== "/" || !shelfHoldsPlace(activeShelf, route));

/** What the page shows now, as a shelf would save it. */
export interface ShownView {
	query: string;
	sortOrder: SmartShelfFilter["sortOrder"];
	hideRead: boolean;
	language?: string | null;
	format?: string | null;
	sequence?: SmartShelfFilter["sequence"];
	readState?: SmartShelfFilter["readState"];
	route: BookRouteFilters;
}

/** Whether the page shows something other than the shelf as saved. */
export const shelfEdited = (
	filter: SmartShelfFilter,
	shown: ShownView,
): boolean =>
	filter.query !== shown.query ||
	filter.sortOrder !== shown.sortOrder ||
	filter.hideRead !== shown.hideRead ||
	(filter.language ?? null) !== (shown.language ?? null) ||
	(filter.format ?? null) !== (shown.format ?? null) ||
	(filter.sequence ?? null) !== (shown.sequence ?? null) ||
	(filter.readState ?? null) !== (shown.readState ?? null) ||
	!shelfMatchesRoute(filter, shown.route);
