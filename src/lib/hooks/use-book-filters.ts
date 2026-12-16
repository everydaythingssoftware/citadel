import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
	BookListField,
	FilterValuePage,
	LibraryBookFacets,
	LibraryBookQuery,
} from "@/bindings";
import {
	type FilterCatalog,
	type FilterChipModel,
	type FilterField,
	type FilterState,
	type FilterValue,
	filterChips,
	isListField,
	type ListField,
	listFilter,
	type PlaceValue,
	NO_VIEW_FILTER_STATE,
	POLARITY,
	type Polarity,
	pickValue,
	placeRoute,
	placeValue,
	removeChip,
	setVerb,
	type Verb,
	valueOn,
	type ViewFilterState,
} from "@/lib/filter-conditions";
import {
	emptyExpression,
	expressionFromState,
	type FilterExpression,
	type FilterMatch,
	removeCondition,
	stateFromExpression,
	validateExpression,
} from "@/lib/filter-expression";
import {
	addOrGroup,
	type ChipDragSource,
	type ChipDropTarget,
	conditionAtPath,
	dropFilterChip,
	expressionView,
	type ExpressionView,
	pickValueInExpression,
	setConditionVerb,
	toggleConditionValue,
} from "@/lib/filter-groups";
import { withPlace } from "@/lib/filter-target";
import { buildFilterCatalog, menuFields } from "@/lib/filter-menu";
import {
	BOOK_LIST_FIELD,
	fieldsInScope,
	rememberFilterValues,
	scopeKey,
} from "@/lib/filter-values";
import { useFilterTarget } from "@/lib/hooks/use-filter-target";
import { useLatestAnswer } from "@/lib/hooks/use-latest-answer";
import { useOpenShelf } from "@/lib/hooks/use-open-shelf";
import { useShelfEditing } from "@/lib/hooks/use-shelf-edit-mode";
import { shelfNavigation } from "@/lib/navigation/shelf-routes";
import { filterStateFromShown, type ShelfLayer } from "@/lib/shelf-layer";
import {
	type BookRouteFilters,
	sameRoute,
	shownFromShelfFilter,
} from "@/lib/shelves";
import {
	useAuthors,
	useBookCache,
	useLibraryActions,
	useLibraryReady,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";
import { useShelfSession } from "@/stores/library-view/shelf-session";
import { useLibraryView } from "@/stores/library-view/store";

/**
 * Where the Filter menu, a chip's picker and type-to-filter get their
 * values: those among the books the page shows.
 */
export interface FilterValueSource {
	/** Stands for the books in view: a new key lists the values again. */
	key: string;
	/** The page's place, which value lists leave out: it is the page. */
	place: PlaceValue | null;
	/** One field's values among the books in view, found by `search`. */
	list: (
		field: ListField,
		search: string | null,
		limit: number,
		at?: FilterPath | null,
	) => Promise<FilterValuePage>;
}

export interface FilterPath {
	item: number;
	condition?: number;
}

export interface FilterPickTarget {
	/** Add a new condition to this group item, or edit `path` in place. */
	groupItem?: number;
	path?: FilterPath;
}

export interface BookFilters {
	state: FilterState;
	/**
	 * On a shelf with filters laid over it, the shelf's own rules: a value
	 * they already hold is not offered again, nor added twice.
	 */
	rules: FilterState | null;
	/** Names the values that are on; status and place in series' choices. */
	catalog: FilterCatalog;
	/** The fields the Filter menu offers here. */
	fields: FilterField[];
	chips: FilterChipModel[];
	/** The whole applied expression, flat filters included. */
	expression: FilterExpression;
	/** Conditions and groups laid out for the filter bar and sheet. */
	expressionView: ExpressionView;
	/** A group or top-level any is active: the bar shows trays and words. */
	grouped: boolean;
	/** Top-level match: all or any. */
	match: FilterMatch;
	/** Something besides the place filters the page. */
	filtered: boolean;
	/** The Filter menu, open or not: F and the button both open it. */
	menuOpen: boolean;
	setMenuOpen: (open: boolean) => void;
	/** The group the Filter menu is adding a filter to, while open. */
	menuGroup: number | null;
	setMenuGroup: (groupItem: number | null) => void;
	/** Element anchoring the Filter menu when opened from a group tray. */
	menuAnchor: HTMLElement | null;
	openMenuForGroup: (groupItem: number, anchor?: HTMLElement | null) => void;
	/** A value chosen from the menu or a picker: ticked, or unticked. */
	pick: (
		field: FilterField,
		value: FilterValue,
		polarity?: Polarity,
		target?: FilterPickTarget,
	) => void;
	/** Several values toggled in one update (e.g. Shift-click range in a picker). */
	pickMany: (
		field: FilterField,
		values: readonly FilterValue[],
		polarity?: Polarity,
		target?: FilterPickTarget,
	) => void;
	setVerb: (chip: FilterChipModel, verb: Verb) => void;
	remove: (chip: FilterChipModel) => void;
	/** Replace the expression; flat expressions fold back into the state. */
	applyExpression: (expression: FilterExpression) => void;
	/** Add an empty any ("or") group at the front and open Filter for it. */
	addGroup: () => void;
	/** A filter chip dropped on another chip or a group tray. */
	dropChip: (source: ChipDragSource, target: ChipDropTarget) => void;
	clear: () => void;
	values: FilterValueSource;
}

/**
 * The filters' model from their state, the catalog and how a new state
 * applies: shared by the page and its stories.
 */
export const bookFilters = ({
	state,
	rules = null,
	expression,
	apply,
	applyExpression,
	catalog,
	valueFields,
	seriesPage,
	menuOpen,
	setMenuOpen,
	menuGroup = null,
	setMenuGroup = () => {},
	menuAnchor = null,
	setMenuAnchor = () => {},
	values,
}: {
	state: FilterState;
	/** A shelf's own rules, under a layer of filters (`state`). */
	rules?: FilterState | null;
	/** The applied expression; derived from `state` when flat. */
	expression?: FilterExpression;
	catalog: FilterCatalog;
	/** The value fields with values in view; none while unknown. */
	valueFields: readonly ListField[] | null;
	seriesPage: boolean;
	apply: (next: FilterState) => void;
	applyExpression?: (expression: FilterExpression) => void;
	menuOpen: boolean;
	setMenuOpen: (open: boolean) => void;
	menuGroup?: number | null;
	setMenuGroup?: (groupItem: number | null) => void;
	menuAnchor?: HTMLElement | null;
	setMenuAnchor?: (anchor: HTMLElement | null) => void;
	values: FilterValueSource;
}): BookFilters => {
	const current = expression ?? expressionFromState(state);
	const flat = stateFromExpression(current) !== null;
	const view = expressionView(current, catalog, values.place);
	const chips = flat ? filterChips(state, catalog) : view.chips;
	const applyNext =
		applyExpression ??
		((next: FilterExpression) => {
			const nextState = stateFromExpression(next);
			if (nextState !== null) apply(nextState);
		});
	const closeAwareSetMenuOpen = (open: boolean) => {
		if (!open) {
			setMenuGroup(null);
			setMenuAnchor(null);
		}
		setMenuOpen(open);
	};
	const pickMany: BookFilters["pickMany"] = (
		field,
		picked,
		polarity = POLARITY.include,
		target,
	) => {
		if (picked.length === 0) return;
		const pickTarget =
			target ?? (menuGroup !== null ? { groupItem: menuGroup } : undefined);
		if (pickTarget?.path !== undefined) {
			let next = current;
			for (const value of picked) {
				const before = conditionAtPath(next, pickTarget.path);
				if (before === null || before.field !== field) break;
				next = toggleConditionValue(
					next,
					pickTarget.path,
					field,
					value,
					polarity,
				);
			}
			applyNext(next);
			return;
		}
		if (pickTarget?.groupItem !== undefined || !flat) {
			let next = current;
			for (const value of picked) {
				next = pickValueInExpression(
					next,
					field,
					value,
					polarity,
					pickTarget?.groupItem,
				);
			}
			applyNext(next);
			return;
		}
		let next = state;
		for (const value of picked) {
			if (inRules(rules, next, field, value, polarity)) continue;
			next = pickValue(next, field, value, polarity);
		}
		apply(next);
	};
	return {
		state,
		rules,
		catalog,
		fields: menuFields(valueFields, catalog, state, seriesPage, current),
		chips,
		expression: current,
		expressionView: view,
		grouped: !flat,
		match: current.match,
		filtered: chips.length > 0,
		menuOpen,
		setMenuOpen: closeAwareSetMenuOpen,
		menuGroup,
		setMenuGroup,
		menuAnchor,
		openMenuForGroup: (groupItem, anchor = null) => {
			setMenuGroup(groupItem);
			setMenuAnchor(anchor);
			setMenuOpen(true);
		},
		values,
		pick: (field, value, polarity = POLARITY.include, target) =>
			pickMany(field, [value], polarity, target),
		pickMany,
		setVerb: (chip, verb) => {
			if (chip.path !== undefined) {
				applyNext(setConditionVerb(current, chip.path, verb));
				return;
			}
			if (isListField(chip.field))
				apply(setVerb(state, chip.field, chip.polarity, verb));
		},
		remove: (chip) => {
			if (chip.path !== undefined) {
				applyNext(removeCondition(current, chip.path));
				return;
			}
			apply(removeChip(state, chip.field, chip.polarity));
		},
		applyExpression: (next) => {
			validateExpression(next);
			applyNext(next);
		},
		addGroup: () => {
			applyNext(addOrGroup(current));
			setMenuGroup(0);
			setMenuAnchor(null);
			setMenuOpen(false);
		},
		dropChip: (source, target) => {
			const next = dropFilterChip(current, source, target);
			if (next !== current) applyNext(next);
		},
		clear: () => {
			applyNext(emptyExpression());
		},
	};
};

/**
 * Whether the shelf's own rules already hold a value the layer doesn't:
 * adding it again would only repeat them.
 */
export const inRules = (
	rules: FilterState | null,
	state: FilterState,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity = POLARITY.include,
): boolean =>
	rules !== null &&
	valueOn(rules, field, value, polarity) &&
	!valueOn(state, field, value, polarity);

/** The filter fields already returned by the page's batched BookView query. */
export interface FilterViewFields {
	fields: BookListField[] | null;
}

/**
 * The Filter menu's values for the books in view: those `scope` (the
 * page's own grid query) matches, listed again when it changes or the
 * library is written to. Also the value fields that have any, which it
 * keeps current so the menu opens with them.
 */
export const useFilterValues = (
	scope: LibraryBookQuery,
	place: PlaceValue | null,
	viewFields?: FilterViewFields,
): {
	source: FilterValueSource;
	fields: ListField[] | null;
	namesVersion: number;
} => {
	const actions = useLibraryActions();
	const ready = useLibraryReady();
	const generation = useBookCache().generation;
	const [namesVersion, setNamesVersion] = useState(0);
	const key = scopeKey(scope, generation);
	const placeKey = JSON.stringify(place);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for the scope; the place's key for the place.
	const source = useMemo<FilterValueSource>(
		() => ({
			key,
			place,
			list: async (field, search, limit, at) => {
				const page = await actions.listFilterValues(
					scope,
					BOOK_LIST_FIELD[field],
					search,
					limit,
					at ?? null,
				);
				if (rememberFilterValues(field, page.values)) {
					setNamesVersion((version) => version + 1);
				}
				return page;
			},
		}),
		[key, placeKey, actions],
	);
	const fromView = viewFields !== undefined;
	const viewFieldsKey = fromView
		? viewFields.fields === null
			? null
			: `${key}:view:${JSON.stringify(viewFields.fields)}`
		: `${key}:list`;
	const fields = useLatestAnswer(ready ? viewFieldsKey : null, async () => {
		const placeField = place === null ? null : BOOK_LIST_FIELD[place.field];
		const [withValues, placeValues] = await Promise.all([
			fromView && viewFields.fields !== null
				? Promise.resolve(viewFields.fields)
				: actions.listFilterFields(scope),
			placeField === null
				? Promise.resolve(null)
				: actions.listFilterValues(scope, placeField, null, 2),
		]);
		if (place !== null && placeValues !== null) {
			if (rememberFilterValues(place.field, placeValues.values)) {
				setNamesVersion((version) => version + 1);
			}
		}
		return fieldsInScope(withValues, place, placeValues);
	});
	return { source, fields: fields?.value ?? null, namesVersion };
};

/** Whether any filter, kept or left out, names a value of `field`. */
const conditionUsesField = (
	item: FilterExpression["items"][number],
	field: ListField,
): boolean => {
	if (item.kind === "condition")
		return item.field === field && item.values.length > 0;
	return item.items.some((child) => conditionUsesField(child, field));
};

const names = (
	states: readonly FilterState[],
	expressions: readonly FilterExpression[],
	field: ListField,
): boolean =>
	states.some((state) => {
		const list = listFilter(state, field);
		return list.included.length > 0 || list.excluded.length > 0;
	}) ||
	expressions.some((expression) =>
		expression.items.some((item) => conditionUsesField(item, field)),
	);

/**
 * The library's lists that name the values that are on, loaded when a
 * filter needs a name from one: the chips' and the page heading's.
 */
const useValueNames = (
	states: readonly FilterState[],
	expressions: readonly FilterExpression[] = [],
) => {
	const actions = useLibraryActions();
	const ready = useLibraryReady();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	const wants = (field: ListField) => names(states, expressions, field);
	const wantsAuthors = wants("authors");
	const wantsSeries = wants("series");
	const wantsTags = wants("tags");
	const wantsPublishers = wants("publishers");
	useEffect(() => {
		if (!ready) return;
		if (wantsAuthors && authors === null) void actions.loadAuthors();
		if (wantsSeries && series === null) void actions.loadSeries();
		if (wantsTags && tags === null) void actions.loadTags();
		if (wantsPublishers && publishers === null) void actions.loadPublishers();
	}, [
		ready,
		wantsAuthors,
		wantsSeries,
		wantsTags,
		wantsPublishers,
		authors,
		series,
		tags,
		publishers,
		actions,
	]);
	return useMemo(
		() => ({ authors, series, tags, publishers }),
		[authors, series, tags, publishers],
	);
};

/**
 * The page's filters as chips, and what changes them: the route's lists,
 * by navigating, and the view's, in the library-view store. On a shelf out
 * of edit mode they are a layer over it instead (shelf-layer), which leaves
 * the shelf as saved. Every change applies at once.
 */
export const useBookFilters = ({
	route,
	query,
	placeFacets,
	seriesPage,
	layer,
	viewFields,
}: {
	route: BookRouteFilters;
	/** The page's own grid query: the books whose values the menu offers. */
	query: LibraryBookQuery;
	placeFacets: LibraryBookFacets | null;
	seriesPage: boolean;
	/** The open shelf's layer, when filters go there and not to its rules. */
	layer: { shelfId: string; layer: ShelfLayer } | null;
	/** The BookView query's filter fields, when it covers `query`. */
	viewFields?: FilterViewFields;
}): BookFilters => {
	const navigate = useNavigate();
	const hideRead = useLibraryView((s) => s.hideRead);
	const readState = useLibraryView((s) => s.readState);
	const sequence = useLibraryView((s) => s.sequence);
	const languages = useLibraryView((s) => s.languages);
	const formats = useLibraryView((s) => s.formats);
	const excludedLanguages = useLibraryView((s) => s.excludedLanguages);
	const excludedFormats = useLibraryView((s) => s.excludedFormats);
	const anyOf = useLibraryView((s) => s.anyOf);
	const emptyFields = useLibraryView((s) => s.emptyFields);
	const excludedEmptyFields = useLibraryView((s) => s.excludedEmptyFields);
	const [menuOpen, setMenuOpen] = useState(false);

	const urlRouteKey = JSON.stringify(route);
	const [pendingRoute, setPendingRoute] = useState<{
		fromKey: string;
		route: BookRouteFilters;
	} | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the URL route key clears a pending route once the router commits it.
	useEffect(() => {
		setPendingRoute(null);
	}, [urlRouteKey]);
	// The route an action just wrote takes effect at once, before the router
	// commits it, so a following click never reads the old rules back.
	const currentRoute =
		pendingRoute !== null && pendingRoute.fromKey === urlRouteKey
			? pendingRoute.route
			: route;
	const routeKey = JSON.stringify(currentRoute);
	// biome-ignore lint/correctness/useExhaustiveDependencies: routeKey stands for currentRoute
	const place = useMemo(() => placeValue(currentRoute), [routeKey]);
	const values = useFilterValues(query, place, viewFields);
	const pageView = useMemo<ViewFilterState>(
		() => ({
			hideRead,
			readState,
			sequence,
			languages,
			formats,
			excludedLanguages,
			excludedFormats,
			anyOf,
			emptyFields,
			excludedEmptyFields,
		}),
		[
			hideRead,
			readState,
			sequence,
			languages,
			formats,
			excludedLanguages,
			excludedFormats,
			anyOf,
			emptyFields,
			excludedEmptyFields,
		],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: routeKey stands for currentRoute
	const pageState = useMemo<FilterState>(
		() => ({ route: currentRoute, view: pageView }),
		[routeKey, pageView],
	);
	const openShelf = useOpenShelf();
	const shelfId = openShelf.isSome ? openShelf.value.shelf.id : null;
	const editing = useShelfEditing(openShelf);
	const editingDraft = useShelfSession((s) =>
		shelfId !== null && s.editingShelfId === shelfId ? s.editingDraft : null,
	);
	const shelfShown = useMemo(
		() =>
			openShelf.isSome
				? shownFromShelfFilter(openShelf.value.shelf.filter)
				: null,
		[openShelf],
	);
	const shelfState = useMemo<FilterState | null>(
		() => (shelfShown === null ? null : filterStateFromShown(shelfShown)),
		[shelfShown],
	);
	const editingState =
		editing && shelfId !== null
			? editingDraft !== null
				? filterStateFromShown(editingDraft.shown)
				: (shelfState ?? pageState)
			: null;
	const [menuGroup, setMenuGroup] = useState<number | null>(null);
	const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
	const onShelfRoute = shelfId !== null;
	const rawState =
		editingState !== null
			? editingState
			: layer === null
				? pageState
				: layer.layer.filters;
	const commitRoute = useCallback(
		(next: BookRouteFilters) => {
			if (sameRoute(currentRoute, next)) return;
			setPendingRoute({ fromKey: urlRouteKey, route: next });
			if (shelfId !== null) void navigate(shelfNavigation(shelfId, next));
			else void navigate({ to: "/", search: next });
		},
		[currentRoute, urlRouteKey, navigate, shelfId],
	);
	const filterTarget = useFilterTarget({
		route: currentRoute,
		view: pageView,
		editingShelfId:
			editing && shelfId !== null && shelfShown !== null ? shelfId : null,
		editingDraft,
		editingShown: shelfShown,
		layerShelfId: layer === null ? null : layer.shelfId,
		layer: layer === null ? null : layer.layer,
		writeRoute: commitRoute,
	});
	const expression = filterTarget.expression;
	const flatState = stateFromExpression(expression);
	const state: FilterState =
		flatState !== null
			? onShelfRoute
				? { ...flatState, placeless: true }
				: layer === null
					? withPlace(flatState, currentRoute)
					: {
							...flatState,
							...(rawState.placeless === true ? { placeless: true } : {}),
						}
			: {
					route: onShelfRoute
						? {}
						: layer === null
							? placeRoute(pageState.route)
							: {},
					view: NO_VIEW_FILTER_STATE,
					...(rawState.placeless === true ? { placeless: true } : {}),
				};
	const lists = useValueNames(
		layer === null
			? [rawState]
			: [rawState, ...(shelfState !== null ? [shelfState] : [])],
		[expression],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: namesVersion refreshes fallback names learned from listFilterValues
	const catalog = useMemo(
		() => buildFilterCatalog({ ...lists, placeFacets }, state, expression),
		[lists, placeFacets, state, expression, values.namesVersion],
	);

	return bookFilters({
		state,
		rules: layer === null ? null : (shelfState ?? pageState),
		expression,
		catalog,
		valueFields: values.fields,
		seriesPage,
		apply: filterTarget.applyState,
		applyExpression: filterTarget.applyExpression,
		menuOpen,
		setMenuOpen,
		menuGroup,
		setMenuGroup,
		menuAnchor,
		setMenuAnchor,
		values: values.source,
	});
};
