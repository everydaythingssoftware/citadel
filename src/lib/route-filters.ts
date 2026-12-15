import type { ShelfListField, ShelfRules } from "@/lib/platform/settings/types";

/**
 * The Books route's filters (its search params). Every value of every list
 * must match, two tags meaning books with both, unless the list is in
 * `anyOf`; every `not` value must not.
 */
export interface BookRouteFilters {
	authors?: string[];
	series?: number[];
	tags?: number[];
	publishers?: number[];
	notAuthors?: string[];
	notSeries?: number[];
	notTags?: number[];
	notPublishers?: number[];
	/** The lists above whose values combine by any rather than all. */
	anyOf?: RouteFilterKind[];
	/**
	 * Kinds where having no value counts as one more value: "Series is
	 * None". With other values of the kind, any of them will do.
	 */
	empty?: RouteFilterKind[];
	/** Kinds where a book must have some value: "Series is not None". */
	notEmpty?: RouteFilterKind[];
	/**
	 * A non-flat filter expression (a top-level any or a group), as compact
	 * JSON in the URL. When present it wins and the flat params are not
	 * written.
	 */
	rules?: ShelfRules;
	/**
	 * An author's, series', tag's or publisher's own page: the first value
	 * of that list is what the page is about (its place), not a filter on
	 * it. Without a scope the route is All Books, or a shelf, filtered.
	 */
	scope?: RouteScope;
}

/** The lists whose first value can be a page's place. */
export type RouteScope = RouteFilterKind;

export const isRouteScope = (value: unknown): value is RouteScope =>
	typeof value === "string" && isRouteFilterKind(value);

/** A route filter's kind: one of the value lists above. */
export type RouteFilterKind = "authors" | "series" | "tags" | "publishers";

export const ROUTE_FILTER_KINDS: readonly RouteFilterKind[] = [
	"authors",
	"series",
	"tags",
	"publishers",
];

/** The route key of each kind's left-out values. */
export const EXCLUDED_ROUTE_KEY = {
	authors: "notAuthors",
	series: "notSeries",
	tags: "notTags",
	publishers: "notPublishers",
} as const satisfies Record<RouteFilterKind, keyof BookRouteFilters>;

type RouteValues<TKind extends RouteFilterKind> = NonNullable<
	BookRouteFilters[TKind]
>;

/** The values of one kind, in the order they were added. */
export const routeValues = <TKind extends RouteFilterKind>(
	route: BookRouteFilters,
	kind: TKind,
): RouteValues<TKind> => (route[kind] ?? []) as RouteValues<TKind>;

/** The values of one kind the route leaves out. */
export const routeExcluded = <TKind extends RouteFilterKind>(
	route: BookRouteFilters,
	kind: TKind,
): RouteValues<TKind> =>
	(route[EXCLUDED_ROUTE_KEY[kind]] ?? []) as RouteValues<TKind>;

/** Whether a kind's values combine by any rather than all. */
export const routeAnyOf = (
	route: BookRouteFilters,
	kind: RouteFilterKind,
): boolean => (route.anyOf ?? []).includes(kind);

/** Whether a kind keeps books with no value ("is None"). */
export const routeEmpty = (
	route: BookRouteFilters,
	kind: RouteFilterKind,
): boolean => (route.empty ?? []).includes(kind);

/** Whether a kind leaves books with no value out ("is not None"). */
export const routeNotEmpty = (
	route: BookRouteFilters,
	kind: RouteFilterKind,
): boolean => (route.notEmpty ?? []).includes(kind);

/** How many values a kind keeps, None counted as one. */
const keptCount = (route: BookRouteFilters, kind: RouteFilterKind): number =>
	routeValues(route, kind).length + (routeEmpty(route, kind) ? 1 : 0);

const hasRules = (route: BookRouteFilters): boolean =>
	route.rules !== undefined && route.rules.items.length > 0;

/**
 * The route with each empty list dropped and no value twice. Any of
 * stays only on a kind with two values or more, None counted, where it
 * means something.
 */
export const cleanRoute = (route: BookRouteFilters): BookRouteFilters => {
	if (hasRules(route) && route.rules !== undefined) {
		const scope =
			route.scope !== undefined && routeValues(route, route.scope).length > 0
				? route.scope
				: undefined;
		return {
			rules: route.rules,
			...(scope === undefined
				? {}
				: {
						[scope]: routeValues(route, scope),
						scope,
					}),
		} as BookRouteFilters;
	}
	const clean: Record<string, unknown> = {};
	for (const kind of ROUTE_FILTER_KINDS) {
		const values = [...new Set<string | number>(routeValues(route, kind))];
		if (values.length > 0) clean[kind] = values;
		const excluded = [...new Set<string | number>(routeExcluded(route, kind))];
		if (excluded.length > 0) clean[EXCLUDED_ROUTE_KEY[kind]] = excluded;
	}
	const anyOf = ROUTE_FILTER_KINDS.filter(
		(kind) => routeAnyOf(route, kind) && keptCount(route, kind) > 1,
	);
	if (anyOf.length > 0) clean.anyOf = anyOf;
	const empty = ROUTE_FILTER_KINDS.filter((kind) => routeEmpty(route, kind));
	if (empty.length > 0) clean.empty = empty;
	const notEmpty = ROUTE_FILTER_KINDS.filter(
		(kind) => routeNotEmpty(route, kind) && !routeEmpty(route, kind),
	);
	if (notEmpty.length > 0) clean.notEmpty = notEmpty;
	if (route.scope !== undefined && routeValues(route, route.scope).length > 0)
		clean.scope = route.scope;
	return clean as BookRouteFilters;
};

export const hasRouteFilters = (route: BookRouteFilters): boolean =>
	hasRules(route) ||
	ROUTE_FILTER_KINDS.some(
		(kind) =>
			routeValues(route, kind).length > 0 ||
			routeExcluded(route, kind).length > 0 ||
			routeEmpty(route, kind) ||
			routeNotEmpty(route, kind),
	);

/** The value lists the view keeps; the route keeps the rest. */
export type ViewListField = "languages" | "formats";

export const isViewListField = (
	field: ShelfListField | string,
): field is ViewListField => field === "languages" || field === "formats";

export const isRouteFilterKind = (
	field: ShelfListField | string,
): field is RouteFilterKind =>
	(ROUTE_FILTER_KINDS as readonly string[]).includes(field);

/** What a page is about: the place that names it and lays it out. */
export type RoutePlace =
	| { kind: "author"; id: string }
	| { kind: "series"; id: number }
	| { kind: "tag"; id: number }
	| { kind: "publisher"; id: number };

/**
 * The author, series, tag or publisher a page is about: the first value of
 * its scope's list. A route without a scope has no place, whatever it
 * filters by: an author filter on All Books stays a filter.
 */
export const routePlace = (route: BookRouteFilters): RoutePlace | undefined => {
	switch (route.scope) {
		case undefined:
			return undefined;
		case "authors": {
			const [id] = routeValues(route, "authors");
			return id === undefined ? undefined : { kind: "author", id };
		}
		case "series": {
			const [id] = routeValues(route, "series");
			return id === undefined ? undefined : { kind: "series", id };
		}
		case "tags": {
			const [id] = routeValues(route, "tags");
			return id === undefined ? undefined : { kind: "tag", id };
		}
		case "publishers": {
			const [id] = routeValues(route, "publishers");
			return id === undefined ? undefined : { kind: "publisher", id };
		}
	}
};

/**
 * Of the view's own lists, languages and formats, those that combine by
 * any: only one with two values or more, None counted, where it means
 * something.
 */
export const viewAnyOf = (
	fields: readonly ShelfListField[],
	lists: {
		languages: readonly string[];
		formats: readonly string[];
		emptyFields?: readonly ShelfListField[];
	},
): ViewListField[] =>
	(["languages", "formats"] as const).filter(
		(field) =>
			fields.includes(field) &&
			lists[field].length +
				((lists.emptyFields ?? []).includes(field) ? 1 : 0) >
				1,
	);
