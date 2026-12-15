import { none, type Option, some } from "@/lib/option";
import {
	type BookRouteFilters,
	cleanRoute,
	type RouteFilterKind,
	type RoutePlace,
	routeFiltersFromSearch,
	routePlace,
	routeValues,
} from "@/lib/shelves";
import { shelfIdAtPath } from "./shelf-routes";

/**
 * A place's own page has its own address: /authors/<id>, /series/<id>,
 * /tags/<id>, /publishers/<id>, by the library's database id, which stays
 * the same when the place is renamed and is never shared by two of them.
 * Its filters are the search params, as on All Books ("/"), which never has
 * a place: filtering All Books by an author keeps it All Books.
 */
export const PLACE_KIND_FIELD = {
	author: "authors",
	series: "series",
	tag: "tags",
	publisher: "publishers",
} as const satisfies Record<RoutePlace["kind"], RouteFilterKind>;

const FIELD_PLACE_KIND = {
	authors: "author",
	series: "series",
	tags: "tag",
	publishers: "publisher",
} as const satisfies Record<RouteFilterKind, RoutePlace["kind"]>;

const PLACE_PATH = /^\/(authors|series|tags|publishers)\/([^/]+)\/?$/;

/** The path of a place's own page. */
export const placePath = (place: RoutePlace): string =>
	`/${PLACE_KIND_FIELD[place.kind]}/${encodeURIComponent(String(place.id))}`;

/** A place from its kind's list and the id in its path, if the id is one. */
export const placeFromParam = (
	field: RouteFilterKind,
	param: string,
): Option<RoutePlace> => {
	const kind = FIELD_PLACE_KIND[field];
	if (kind === "author")
		return param === "" ? none() : some({ kind, id: param });
	const id = Number(param);
	return param !== "" && Number.isInteger(id) && id >= 0
		? some({ kind, id })
		: none();
};

/** The place whose page a path is, if it is one. */
export const placeAtPath = (pathname: string): Option<RoutePlace> => {
	const match = PLACE_PATH.exec(pathname);
	if (match === null) return none();
	const [, field, param] = match;
	if (field === undefined || param === undefined) return none();
	let decoded: string;
	try {
		decoded = decodeURIComponent(param);
	} catch {
		return none();
	}
	return placeFromParam(field as RouteFilterKind, decoded);
};

/** Whether a path shows books: All Books, a place's or a shelf's own page. */
export const isBooksPath = (pathname: string): boolean =>
	pathname === "/" ||
	placeAtPath(pathname).isSome ||
	shelfIdAtPath(pathname).isSome;

/**
 * The route a place's page shows: the place first in its list, as the
 * page's scope, and the address's filters after it.
 */
export const routeWithPlace = (
	place: RoutePlace,
	filters: BookRouteFilters,
): BookRouteFilters => {
	const field = PLACE_KIND_FIELD[place.kind];
	const others = (routeValues(filters, field) as (string | number)[]).filter(
		(value) => value !== place.id,
	);
	return cleanRoute({
		...filters,
		[field]: [place.id, ...others],
		scope: field,
	});
};

/** Where a route shows: its place's page, or All Books; and its filters. */
export interface LibraryAddress {
	place: Option<RoutePlace>;
	/** The search params: every filter, less the place. */
	search: BookRouteFilters;
}

/** The address of a route: a place goes in the path, filters in the search. */
export const addressOf = (route: BookRouteFilters): LibraryAddress => {
	const { scope: _scope, ...filters } = route;
	const place = routePlace(route);
	if (place === undefined)
		return { place: none(), search: cleanRoute(filters) };
	const field = PLACE_KIND_FIELD[place.kind];
	const [, ...others] = routeValues(route, field) as (string | number)[];
	return {
		place: some(place),
		search: cleanRoute({ ...filters, [field]: others }),
	};
};

/**
 * The route a books page shows, from its path and search params: a
 * place's page adds its place; elsewhere there is none.
 */
export const routeAtLocation = (
	pathname: string,
	search: unknown,
): Option<BookRouteFilters> => {
	const filters = withoutScope(routeFiltersFromSearch(search));
	if (pathname === "/") return some(filters);
	// A shelf's path holds its identity; its search params are View filters.
	if (shelfIdAtPath(pathname).isSome) return some(filters);
	const place = placeAtPath(pathname);
	return place.isSome ? some(routeWithPlace(place.value, filters)) : none();
};

const withoutScope = ({
	scope: _scope,
	...filters
}: BookRouteFilters): BookRouteFilters => filters;

/** A place's page's search params: filters only; the path holds the place. */
export const placeSearch = (
	search: Record<string, unknown>,
): BookRouteFilters => withoutScope(routeFiltersFromSearch(search));

/**
 * Where an older address for "/" belongs now. A `scope` named a tag's or
 * publisher's page; `author_id` and `series_id`, from before lists, an
 * author's or series' page. Anything else is All Books, filtered.
 */
export const legacyPlaceRoute = (search: unknown): BookRouteFilters => {
	const raw = (search ?? {}) as Record<string, unknown>;
	const route = routeFiltersFromSearch(search);
	if (route.scope !== undefined) return route;
	const single = (value: unknown) =>
		value !== undefined && value !== null && value !== "";
	const legacyScope: RouteFilterKind | undefined = single(raw.author_id)
		? "authors"
		: single(raw.series_id)
			? "series"
			: undefined;
	if (legacyScope === undefined) return route;
	// The singleton was the page's place: first in its list.
	// The router reads `author_id=12` as a number; author ids are strings.
	const singleton = routeFiltersFromSearch(
		legacyScope === "authors"
			? { authors: String(raw.author_id) }
			: { series: raw.series_id },
	);
	const [id] = routeValues(singleton, legacyScope) as (string | number)[];
	if (id === undefined) return route;
	const others = (
		routeValues(route, legacyScope) as (string | number)[]
	).filter((value) => value !== id);
	return cleanRoute({
		...route,
		[legacyScope]: [id, ...others],
		scope: legacyScope,
	});
};
