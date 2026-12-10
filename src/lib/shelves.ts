import type { SmartShelfFilter } from "@/lib/platform/settings/types";

/**
 * The Books route's filters (its search params). Every value of every list
 * must match: two tags means books with both.
 */
export interface BookRouteFilters {
	authors?: string[];
	series?: number[];
	tags?: number[];
	publishers?: number[];
}

/** A route filter's kind: one of the lists above. */
export type RouteFilterKind = keyof BookRouteFilters;

export const ROUTE_FILTER_KINDS: readonly RouteFilterKind[] = [
	"authors",
	"series",
	"tags",
	"publishers",
];

/** The values of one kind, in the order they were added. */
export const routeValues = <TKind extends RouteFilterKind>(
	route: BookRouteFilters,
	kind: TKind,
): NonNullable<BookRouteFilters[TKind]> =>
	(route[kind] ?? []) as NonNullable<BookRouteFilters[TKind]>;

/** The route with each empty list dropped, and no value twice. */
export const cleanRoute = (route: BookRouteFilters): BookRouteFilters => {
	const clean: BookRouteFilters = {};
	for (const kind of ROUTE_FILTER_KINDS) {
		const values = [...new Set<string | number>(routeValues(route, kind))];
		if (values.length > 0)
			(clean as Record<RouteFilterKind, (string | number)[]>)[kind] = values;
	}
	return clean;
};

export const hasRouteFilters = (route: BookRouteFilters): boolean =>
	ROUTE_FILTER_KINDS.some((kind) => routeValues(route, kind).length > 0);

/** The same values, in any order. */
export const sameValues = (
	a: readonly (string | number)[],
	b: readonly (string | number)[],
): boolean => {
	const set = new Set(a);
	return set.size === new Set(b).size && b.every((value) => set.has(value));
};

export const sameRoute = (a: BookRouteFilters, b: BookRouteFilters): boolean =>
	ROUTE_FILTER_KINDS.every((kind) =>
		sameValues(routeValues(a, kind), routeValues(b, kind)),
	);

const listOr = <TValue>(
	list: TValue[] | undefined,
	single: TValue | null | undefined,
): TValue[] =>
	list ?? (single === undefined || single === null ? [] : [single]);

/** A shelf's lists, reading a shelf saved with one of each as well. */
export const shelfLists = (
	filter: SmartShelfFilter,
): BookRouteFilters & { languages: string[]; formats: string[] } => ({
	authors: listOr(filter.authorIds, filter.authorId),
	series: listOr(filter.seriesIds, filter.seriesId),
	tags: listOr(filter.tagIds, filter.tagId),
	publishers: listOr(filter.publisherIds, filter.publisherId),
	languages: listOr(filter.languages, filter.language),
	formats: listOr(filter.formats, filter.format),
});

/** The route part of a shelf, as search params for opening it. */
export const shelfRouteFilters = (
	filter: SmartShelfFilter,
): BookRouteFilters => {
	const {
		languages: _languages,
		formats: _formats,
		...route
	} = shelfLists(filter);
	return cleanRoute(route);
};

/**
 * The route filters of the current view, as shelf filter fields. Ids are
 * library-local, so a shelf with any of them is scoped to `libraryId`.
 */
export const routeFiltersToShelf = (
	route: BookRouteFilters,
	libraryId: string | undefined,
): Pick<
	SmartShelfFilter,
	"authorIds" | "seriesIds" | "tagIds" | "publisherIds" | "libraryId"
> => {
	const clean = cleanRoute(route);
	return {
		...(clean.authors !== undefined && { authorIds: clean.authors }),
		...(clean.series !== undefined && { seriesIds: clean.series }),
		...(clean.tags !== undefined && { tagIds: clean.tags }),
		...(clean.publishers !== undefined && { publisherIds: clean.publishers }),
		...(hasRouteFilters(clean) && libraryId !== undefined && { libraryId }),
	};
};

/** Whether a shelf belongs in this library; shelves without ids are global. */
export const shelfInLibrary = (
	filter: SmartShelfFilter,
	libraryId: string | undefined,
): boolean => filter.libraryId === undefined || filter.libraryId === libraryId;

/** Whether the current route shows exactly the shelf's route filters. */
export const shelfMatchesRoute = (
	filter: SmartShelfFilter,
	route: BookRouteFilters,
): boolean => sameRoute(shelfRouteFilters(filter), route);

const strings = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === "string")
		: typeof value === "string"
			? [value]
			: [];

const integers = (value: unknown): number[] =>
	(Array.isArray(value) ? value : [value])
		.map((entry) => (typeof entry === "string" ? Number(entry) : entry))
		.filter((entry): entry is number => Number.isInteger(entry));

/**
 * Read the route's filters out of an untyped search object: lists, or the
 * single `author_id`-style values of links from before lists.
 */
export const routeFiltersFromSearch = (search: unknown): BookRouteFilters => {
	const raw = (search ?? {}) as Record<string, unknown>;
	return cleanRoute({
		authors: [...strings(raw.authors), ...strings(raw.author_id)],
		series: [...integers(raw.series), ...integers(raw.series_id)],
		tags: [...integers(raw.tags), ...integers(raw.tag_id)],
		publishers: [...integers(raw.publishers), ...integers(raw.publisher_id)],
	});
};

/** The author or series a page is about: its first author, else series. */
export const routePlace = (
	route: BookRouteFilters,
):
	| { kind: "author"; id: string }
	| { kind: "series"; id: number }
	| undefined => {
	const [author] = routeValues(route, "authors");
	if (author !== undefined) return { kind: "author", id: author };
	const [series] = routeValues(route, "series");
	return series === undefined ? undefined : { kind: "series", id: series };
};

/**
 * Whether the route shows the shelf's place: the author or series it was
 * saved in, or neither. Its other filters may differ: those are edits.
 */
export const shelfHoldsPlace = (
	filter: SmartShelfFilter,
	route: BookRouteFilters,
): boolean => {
	const saved = routePlace(shelfRouteFilters(filter));
	const shown = routePlace(route);
	return saved?.kind === shown?.kind && saved?.id === shown?.id;
};

/**
 * Whether landing on a route with filters should clear the text query
 * ("those books in one click"). Not while a shelf is open in its own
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
	languages?: string[];
	formats?: string[];
	sequence?: SmartShelfFilter["sequence"];
	readState?: SmartShelfFilter["readState"];
	route: BookRouteFilters;
}

/** Whether the page shows something other than the shelf as saved. */
export const shelfEdited = (
	filter: SmartShelfFilter,
	shown: ShownView,
): boolean => {
	const saved = shelfLists(filter);
	return (
		filter.query !== shown.query ||
		filter.sortOrder !== shown.sortOrder ||
		filter.hideRead !== shown.hideRead ||
		!sameValues(saved.languages, shown.languages ?? []) ||
		!sameValues(saved.formats, shown.formats ?? []) ||
		(filter.sequence ?? null) !== (shown.sequence ?? null) ||
		(filter.readState ?? null) !== (shown.readState ?? null) ||
		!shelfMatchesRoute(filter, shown.route)
	);
};
