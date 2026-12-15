import type { BookSequence, ReadState } from "@/bindings";
import {
	type FilterState,
	NO_VIEW_FILTER_STATE,
	placeRoute,
	placeValue,
	type ViewFilterState,
} from "@/lib/filter-conditions";
import {
	expressionFromState,
	type FilterExpression,
	stateFromExpression,
} from "@/lib/filter-expression";
import {
	type BookRouteFilters,
	cleanRoute,
	filterStateFromShown,
	routeValues,
	type ShownView,
	type ViewListField,
} from "@/lib/shelves";
import {
	type ShelfLayer,
	shownWithFilterState,
	shownWithRules,
} from "@/lib/shelf-layer";

/** The view fields the library-view store keeps, as a plain copy. */
export const viewState = (view: ViewFilterState): ViewFilterState => ({
	hideRead: view.hideRead,
	readState: view.readState,
	sequence: view.sequence,
	languages: view.languages,
	formats: view.formats,
	excludedLanguages: view.excludedLanguages,
	excludedFormats: view.excludedFormats,
	anyOf: view.anyOf,
	emptyFields: view.emptyFields,
	excludedEmptyFields: view.excludedEmptyFields,
});

/** A flat expression's state, keeping the place the page is about. */
export const withPlace = (
	next: FilterState,
	current: BookRouteFilters,
): FilterState => {
	const place = placeValue(current);
	if (place === null) return next;
	const existing = routeValues(next.route, place.field) as (string | number)[];
	const values = [
		place.value,
		...existing.filter((value) => value !== place.value),
	];
	const scope = current.scope === place.field ? place.field : next.route.scope;
	const route = cleanRoute({
		...next.route,
		[place.field]: values,
		...(scope !== undefined ? { scope } : {}),
	});
	return { ...next, route };
};

export const expressionOfShown = (shown: ShownView): FilterExpression =>
	shown.rules ?? expressionFromState(filterStateFromShown(shown));

export const expressionOfLayer = (layer: ShelfLayer): FilterExpression =>
	layer.rules ?? expressionFromState(layer.filters);

export const expressionOfPage = (
	route: BookRouteFilters,
	view: ViewFilterState,
): FilterExpression =>
	route.rules !== undefined
		? route.rules
		: expressionFromState({ route, view });

export const shownWithExpression = (
	shown: ShownView,
	expression: FilterExpression,
): ShownView => {
	const flat = stateFromExpression(expression);
	return flat !== null
		? shownWithFilterState(shown, flat)
		: shownWithRules(shown, expression);
};

export const layerWithExpression = (
	layer: ShelfLayer,
	expression: FilterExpression,
): { layer: ShelfLayer; route: BookRouteFilters } => {
	const { rules: _rules, ...rest } = layer;
	const flat = stateFromExpression(expression);
	if (flat !== null) {
		const route = cleanRoute(flat.route);
		return {
			layer: {
				...rest,
				filters: { ...flat, route, placeless: true },
			},
			route,
		};
	}
	return {
		layer: {
			...rest,
			rules: expression,
			filters: { route: {}, view: NO_VIEW_FILTER_STATE, placeless: true },
		},
		route: cleanRoute({ rules: expression }),
	};
};

export interface PageFilters {
	languages: string[];
	formats: string[];
	excludedLanguages: string[];
	excludedFormats: string[];
	anyOf: ViewListField[];
	emptyFields: ViewListField[];
	excludedEmptyFields: ViewListField[];
	sequence: BookSequence | null;
	readState: ReadState | null;
	rules: FilterExpression | null;
}

export interface PageFilterTarget {
	hideRead: boolean;
	setFilters: (filters: PageFilters) => void;
	setHideRead: (hideRead: boolean) => void;
}

/** Writes a filter state and its rules to the library-view store once. */
export const applyPageFilters = (
	view: PageFilterTarget,
	state: FilterState,
	rules: FilterExpression | null,
): void => {
	const { hideRead: nextHideRead, ...filters } = viewState(state.view);
	view.setFilters({
		...filters,
		rules,
		languages: [...filters.languages],
		formats: [...filters.formats],
		excludedLanguages: [...filters.excludedLanguages],
		excludedFormats: [...filters.excludedFormats],
		anyOf: [...filters.anyOf],
		emptyFields: [...filters.emptyFields],
		excludedEmptyFields: [...filters.excludedEmptyFields],
	});
	if (view.hideRead !== nextHideRead) view.setHideRead(nextHideRead);
};

export const pageExpression = (
	expression: FilterExpression,
	currentRoute: BookRouteFilters,
): {
	state: FilterState;
	rules: FilterExpression | null;
	route: BookRouteFilters;
} => {
	const flat = stateFromExpression(expression);
	if (flat !== null) {
		const state = withPlace(flat, currentRoute);
		return { state, rules: null, route: state.route };
	}
	const place = placeRoute(currentRoute);
	return {
		state: { route: place, view: NO_VIEW_FILTER_STATE },
		rules: expression,
		route: cleanRoute({ ...place, rules: expression }),
	};
};

/** Writes an expression to the page store and gives back its route. */
export const writePageExpression = (
	view: PageFilterTarget,
	currentRoute: BookRouteFilters,
	expression: FilterExpression,
): BookRouteFilters => {
	const next = pageExpression(expression, currentRoute);
	applyPageFilters(view, next.state, next.rules);
	return next.route;
};
