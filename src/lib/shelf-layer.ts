import {
	type FilterState,
	NO_VIEW_FILTER_STATE,
	anyFilterOn,
} from "@/lib/filter-conditions";
import type {
	ShelfRuleItem,
	ShelfRules,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	leaveOut,
	membersChanged,
	type ShelfMembers,
	shelfMembers,
	withMembers,
} from "@/lib/shelf-members";
import {
	type BookRouteFilters,
	cleanRoute,
	EXCLUDED_ROUTE_KEY,
	ROUTE_FILTER_KINDS,
	routeAnyOf,
	routeEmpty,
	routeExcluded,
	routeValues,
	type ShownView,
	shelfFilterOf,
} from "@/lib/shelves";

export { filterStateFromShown } from "@/lib/shelves";

/**
 * Filters and a search laid over an open shelf for a while, as Linear lays
 * filters over a saved view: they narrow what the shelf shows without
 * changing the shelf or marking it changed. Edit Shelf changes its rules.
 */
export interface ShelfLayer {
	filters: FilterState;
	query: string;
	/** A non-flat expression laid over the shelf, when there is one. */
	rules?: ShelfRules;
	/** Books temporarily left out of the shelf, without changing it. */
	excludedBookIds?: readonly string[];
}

/** A layer narrows a shelf, which has no place: its first author is a filter. */
export const EMPTY_LAYER: ShelfLayer = {
	filters: { route: {}, view: NO_VIEW_FILTER_STATE, placeless: true },
	query: "",
};

const layerRulesActive = (rules: ShelfRules | undefined): boolean =>
	rules !== undefined && rules.items.length > 0;

/** Whether the layer narrows anything. */
export const layerActive = (layer: ShelfLayer): boolean =>
	layer.query.trim().length > 0 ||
	(layer.rules !== undefined && layerRulesActive(layer.rules)) ||
	anyFilterOn(layer.filters) ||
	(layer.excludedBookIds?.length ?? 0) > 0;

const union = <TValue>(a: readonly TValue[], b: readonly TValue[]) => [
	...new Set([...a, ...b]),
];

/**
 * Whether a merged list combines by any. Both sides must hold, so a list
 * keeps any of only when the other side adds nothing to it; when both add
 * values the result asks for all of them, which can only narrow.
 */
const mergedAny = (
	base: { any: boolean; count: number },
	layer: { any: boolean; count: number },
): boolean =>
	layer.count === 0 ? base.any : base.count === 0 ? layer.any : false;

const mergeRoute = (
	base: BookRouteFilters,
	layer: BookRouteFilters,
): BookRouteFilters => {
	const merged: Record<string, unknown> = { ...base };
	const anyOf: string[] = [];
	for (const kind of ROUTE_FILTER_KINDS) {
		const kept = routeValues(base, kind) as readonly (string | number)[];
		const added = routeValues(layer, kind) as readonly (string | number)[];
		const keptCount = kept.length + (routeEmpty(base, kind) ? 1 : 0);
		const addedCount = added.length + (routeEmpty(layer, kind) ? 1 : 0);
		merged[kind] = union(kept, added);
		merged[EXCLUDED_ROUTE_KEY[kind]] = union(
			routeExcluded(base, kind) as readonly (string | number)[],
			routeExcluded(layer, kind) as readonly (string | number)[],
		);
		if (
			mergedAny(
				{ any: routeAnyOf(base, kind), count: keptCount },
				{ any: routeAnyOf(layer, kind), count: addedCount },
			)
		)
			anyOf.push(kind);
	}
	merged.anyOf = anyOf;
	merged.empty = union(base.empty ?? [], layer.empty ?? []);
	merged.notEmpty = union(base.notEmpty ?? [], layer.notEmpty ?? []);
	return cleanRoute(merged as BookRouteFilters);
};

/**
 * The layer with its route filters from the shelf page's search params:
 * a shelf's View filters live in the URL, never its Shelf rules.
 */
export const layerWithRoute = (
	layer: ShelfLayer,
	route: BookRouteFilters,
): ShelfLayer => {
	const clean = cleanRoute(route);
	const { rules, scope: _scope, ...flat } = clean;
	return {
		...layer,
		rules,
		filters: {
			...layer.filters,
			route: cleanRoute(flat),
			placeless: true,
		},
	};
};

/** The search params a shelf page's View filters serialize to. */
export const layerRoute = (layer: ShelfLayer): BookRouteFilters => {
	const route = cleanRoute(layer.filters.route);
	if (route.rules !== undefined) return cleanRoute({ rules: route.rules });
	if (layer.rules !== undefined && layer.rules.items.length > 0)
		return cleanRoute({ rules: layer.rules });
	return route;
};

/** A shown view after a flat filter state is applied to it. */
export const shownWithFilterState = (
	shown: ShownView,
	next: FilterState,
): ShownView => {
	const { rules: _rules, ...rest } = shown;
	const { view } = next;
	const clean = cleanRoute(next.route);
	const { rules, scope: _scope, ...flat } = clean;
	return {
		...rest,
		hideRead: view.hideRead,
		readState: view.readState,
		sequence: view.sequence,
		languages: [...view.languages],
		formats: [...view.formats],
		excludedLanguages: [...view.excludedLanguages],
		excludedFormats: [...view.excludedFormats],
		viewAnyOf: [...view.anyOf],
		emptyFields: [...view.emptyFields],
		excludedEmptyFields: [...view.excludedEmptyFields],
		route: cleanRoute(flat),
		...(rules !== undefined ? { rules } : {}),
	};
};

/** A shown view after a non-flat expression is applied to it. */
export const shownWithRules = (
	shown: ShownView,
	rules: ShelfRules,
): ShownView => ({
	...shown,
	hideRead: false,
	readState: null,
	sequence: null,
	languages: [],
	formats: [],
	excludedLanguages: [],
	excludedFormats: [],
	viewAnyOf: [],
	emptyFields: [],
	excludedEmptyFields: [],
	route: {},
	rules,
});

/**
 * The layer on its own, as a view: what narrows the shelf. The grid lays
 * it over the shelf as a filter of its own (page-grid-filter), so books
 * added to the shelf by hand must match it too.
 */
export const layerView = (
	layer: ShelfLayer,
	sortOrder: ShownView["sortOrder"],
): ShownView => {
	const view = layer.filters.view;
	return {
		query: layer.query,
		sortOrder,
		hideRead: view.hideRead,
		readState: view.readState,
		sequence: view.sequence,
		languages: [...view.languages],
		formats: [...view.formats],
		excludedLanguages: [...view.excludedLanguages],
		excludedFormats: [...view.excludedFormats],
		viewAnyOf: [...view.anyOf],
		emptyFields: [...view.emptyFields],
		excludedEmptyFields: [...view.excludedEmptyFields],
		route: layer.filters.route,
		...(layer.rules !== undefined && { rules: layer.rules }),
	};
};

const asAllItems = (rules: ShelfRules): ShelfRuleItem[] =>
	rules.match === "all"
		? rules.items
		: [{ kind: "group", match: rules.match, items: rules.items }];

/** Both rules must hold: an all of the shelf's and the layer's. */
const combineRules = (
	shown: ShelfRules | undefined,
	layer: ShelfRules | undefined,
): ShelfRules | undefined => {
	if (layer === undefined) return shown;
	if (shown === undefined) return layer;
	return {
		match: "all",
		items: [...asAllItems(shown), ...asAllItems(layer)],
	};
};

/**
 * The shelf as it shows with the layer over it, as one set of rules for
 * saving it as a new shelf: every value of both, the
 * layer's status and place in series where it sets one, and its search in
 * place of the shelf's (searches can't be combined).
 */
export const layerShown = (shown: ShownView, layer: ShelfLayer): ShownView => {
	const view = layer.filters.view;
	const baseAny = shown.viewAnyOf ?? [];
	const baseEmpty = shown.emptyFields ?? [];
	const list = (field: "languages" | "formats") => {
		const kept = shown[field] ?? [];
		const added = view[field];
		return {
			values: union(kept, added),
			any: mergedAny(
				{
					any: baseAny.includes(field),
					count: kept.length + (baseEmpty.includes(field) ? 1 : 0),
				},
				{
					any: view.anyOf.includes(field),
					count: added.length + (view.emptyFields.includes(field) ? 1 : 0),
				},
			),
		};
	};
	const languages = list("languages");
	const formats = list("formats");
	return {
		...shown,
		query: layer.query.trim().length > 0 ? layer.query : shown.query,
		hideRead: shown.hideRead || view.hideRead,
		readState: view.readState ?? shown.readState ?? null,
		sequence: view.sequence ?? shown.sequence ?? null,
		languages: languages.values,
		formats: formats.values,
		excludedLanguages: union(
			shown.excludedLanguages ?? [],
			view.excludedLanguages,
		),
		excludedFormats: union(shown.excludedFormats ?? [], view.excludedFormats),
		emptyFields: union(baseEmpty, view.emptyFields),
		excludedEmptyFields: union(
			shown.excludedEmptyFields ?? [],
			view.excludedEmptyFields,
		),
		viewAnyOf: [
			...(languages.any ? (["languages"] as const) : []),
			...(formats.any ? (["formats"] as const) : []),
		],
		route: mergeRoute(shown.route, layer.filters.route),
		rules: combineRules(shown.rules, layer.rules),
	};
};

/**
 * The books added and left out by hand when a layer folds into its shelf:
 * kept as they are, so the shelf stays (its rules or the books added) and
 * not the books left out, and a book added by hand stays on it even where
 * the new rules would hide it. The one place to change that.
 */
export const membersAfterFold = (members: ShelfMembers): ShelfMembers =>
	members;

/**
 * Update shelf, from a shelf with filters laid over it: the shelf's rules
 * with the layer's appended (`layerShown`), its books added and left out
 * as `membersAfterFold` keeps them. None when that changes nothing, as for
 * a layer that only repeats the shelf's rules.
 */
export const foldLayer = ({
	filter,
	shown,
	layer,
	libraryId,
}: {
	/** The shelf as saved. */
	filter: SmartShelfFilter;
	/** The shelf's rules as the page shows them, without the layer. */
	shown: ShownView;
	layer: ShelfLayer;
	libraryId: string | undefined;
}): SmartShelfFilter | null => {
	if (!layerActive(layer)) return null;
	const rules = shelfFilterOf(shown, libraryId);
	const folded = shelfFilterOf(layerShown(shown, layer), libraryId);
	const members = shelfMembers(filter);
	const foldedMembers = layer.excludedBookIds?.length
		? leaveOut(membersAfterFold(members), layer.excludedBookIds)
		: membersAfterFold(members);
	if (
		JSON.stringify(folded) === JSON.stringify(rules) &&
		!membersChanged(members, foldedMembers)
	)
		return null;
	return withMembers(folded, foldedMembers, libraryId);
};
