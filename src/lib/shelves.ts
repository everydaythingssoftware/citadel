import { NO_VALUE, type FilterState } from "@/lib/filter-conditions";
import {
	expressionFromState,
	sameExpression,
	stateFromExpression,
} from "@/lib/filter-expression";
import { isFlatExpression } from "@/lib/filter-groups";
import type {
	ShelfFilterField,
	ShelfFilterVerb,
	ShelfListField,
	ShelfRuleCondition,
	ShelfRuleGroup,
	ShelfRules,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	type BookRouteFilters,
	cleanRoute,
	hasRouteFilters,
	isRouteFilterKind,
	isRouteScope,
	isViewListField,
	ROUTE_FILTER_KINDS,
	routeExcluded,
	routeValues,
	type ViewListField,
	viewAnyOf,
} from "@/lib/route-filters";

export * from "@/lib/route-filters";

/** The same values, in any order. */
export const sameValues = (
	a: readonly (string | number)[],
	b: readonly (string | number)[],
): boolean => {
	const set = new Set(a);
	return set.size === new Set(b).size && b.every((value) => set.has(value));
};

export const sameRoute = (
	a: BookRouteFilters,
	b: BookRouteFilters,
): boolean => {
	const [x, y] = [cleanRoute(a), cleanRoute(b)];
	if (x.rules !== undefined || y.rules !== undefined) {
		if (
			x.rules === undefined ||
			y.rules === undefined ||
			!sameExpression(x.rules, y.rules) ||
			x.scope !== y.scope
		)
			return false;
		if (
			x.scope !== undefined &&
			!sameValues(routeValues(x, x.scope), routeValues(y, x.scope))
		)
			return false;
		return true;
	}
	return (
		ROUTE_FILTER_KINDS.every(
			(kind) =>
				sameValues(routeValues(x, kind), routeValues(y, kind)) &&
				sameValues(routeExcluded(x, kind), routeExcluded(y, kind)),
		) &&
		sameValues(x.anyOf ?? [], y.anyOf ?? []) &&
		sameValues(x.empty ?? [], y.empty ?? []) &&
		sameValues(x.notEmpty ?? [], y.notEmpty ?? []) &&
		x.scope === y.scope
	);
};

const listOr = <TValue>(
	list: TValue[] | undefined,
	single: TValue | null | undefined,
): TValue[] =>
	list ?? (single === undefined || single === null ? [] : [single]);

/** A shelf's lists, reading a shelf saved with one of each as well. */
export const shelfLists = (
	filter: SmartShelfFilter,
): BookRouteFilters & {
	languages: string[];
	formats: string[];
	excludedLanguages: string[];
	excludedFormats: string[];
	emptyFields: ViewListField[];
	excludedEmptyFields: ViewListField[];
} => ({
	authors: listOr(filter.authorIds, filter.authorId),
	series: listOr(filter.seriesIds, filter.seriesId),
	tags: listOr(filter.tagIds, filter.tagId),
	publishers: listOr(filter.publisherIds, filter.publisherId),
	notAuthors: filter.excludedAuthorIds ?? [],
	notSeries: filter.excludedSeriesIds ?? [],
	notTags: filter.excludedTagIds ?? [],
	notPublishers: filter.excludedPublisherIds ?? [],
	anyOf: (filter.anyOf ?? []).filter(isRouteFilterKind),
	languages: listOr(filter.languages, filter.language),
	formats: listOr(filter.formats, filter.format),
	excludedLanguages: filter.excludedLanguages ?? [],
	excludedFormats: filter.excludedFormats ?? [],
	empty: (filter.emptyFields ?? []).filter(isRouteFilterKind),
	notEmpty: (filter.excludedEmptyFields ?? []).filter(isRouteFilterKind),
	emptyFields: (filter.emptyFields ?? []).filter(isViewListField),
	excludedEmptyFields: (filter.excludedEmptyFields ?? []).filter(
		isViewListField,
	),
});

const hasAny = (values: readonly unknown[] | undefined): boolean =>
	(values?.length ?? 0) > 0;

const hasText = (value: string | null | undefined): boolean =>
	value !== undefined && value !== null && value.trim().length > 0;

/**
 * Whether a shelf filters by rules of its own: a search, any flat filter
 * field, or a non-empty rules expression. Without any, it is a manual
 * shelf holding only the books added to it by hand.
 */
export const shelfHasRules = (filter: SmartShelfFilter): boolean =>
	hasText(filter.query) ||
	filter.hideRead ||
	filter.sequence != null ||
	filter.readState != null ||
	(filter.rules !== undefined && filter.rules.items.length > 0) ||
	[
		filter.authorIds,
		filter.seriesIds,
		filter.tagIds,
		filter.publisherIds,
		filter.languages,
		filter.formats,
		filter.excludedAuthorIds,
		filter.excludedSeriesIds,
		filter.excludedTagIds,
		filter.excludedPublisherIds,
		filter.excludedLanguages,
		filter.excludedFormats,
		filter.anyOf,
		filter.emptyFields,
		filter.excludedEmptyFields,
	].some(hasAny) ||
	hasText(filter.language) ||
	hasText(filter.format) ||
	hasText(filter.authorId) ||
	filter.seriesId != null ||
	filter.tagId != null ||
	filter.publisherId != null;

/** A shelf's shown view, or a filter state, read as the other. */
export const filterStateFromShown = (shown: ShownView): FilterState => {
	const clean = cleanRoute(shown.route);
	const { rules: _rules, scope: _scope, ...route } = clean;
	const readState = shown.readState ?? null;
	return {
		route: cleanRoute(route),
		view: {
			hideRead: shown.hideRead || readState === "Unread",
			readState: readState === "Read" ? "Read" : null,
			sequence: shown.sequence ?? null,
			languages: shown.languages ?? [],
			formats: shown.formats ?? [],
			excludedLanguages: shown.excludedLanguages ?? [],
			excludedFormats: shown.excludedFormats ?? [],
			anyOf: (shown.viewAnyOf ?? []).filter(isViewListField),
			emptyFields: shown.emptyFields ?? [],
			excludedEmptyFields: shown.excludedEmptyFields ?? [],
		},
		placeless: true,
	};
};

const rulesUseLibraryIds = (rules: ShelfRules): boolean =>
	rules.items.some((item) => {
		if (item.kind === "condition") {
			return (
				isRouteFilterKind(item.field) &&
				item.values.some((value) => value !== NO_VALUE)
			);
		}
		return rulesUseLibraryIds({ match: item.match, items: item.items });
	});

const rulesHasField = (rules: ShelfRules, field: ShelfFilterField): boolean =>
	rules.items.some((item) =>
		item.kind === "condition"
			? item.field === field
			: item.items.some(
					(child) => child.kind === "condition" && child.field === field,
				),
	);

/** The route part of a shelf, as search params for opening it. */
export const shelfRouteFilters = (
	filter: SmartShelfFilter,
): BookRouteFilters => {
	if (filter.rules !== undefined && !isFlatExpression(filter.rules)) {
		return cleanRoute({ rules: filter.rules });
	}
	const {
		languages: _languages,
		formats: _formats,
		excludedLanguages: _excludedLanguages,
		excludedFormats: _excludedFormats,
		emptyFields: _emptyFields,
		excludedEmptyFields: _excludedEmptyFields,
		...route
	} = shelfLists(filter);
	return cleanRoute(route);
};

/** A shelf's saved definition, as the page shows it: rules and view alike. */
export const shownFromShelfFilter = (filter: SmartShelfFilter): ShownView => {
	const lists = shelfLists(filter);
	const nonFlat = filter.rules !== undefined && !isFlatExpression(filter.rules);
	return {
		query: filter.query,
		sortOrder: filter.sortOrder,
		hideRead: filter.hideRead,
		languages: lists.languages,
		formats: lists.formats,
		excludedLanguages: lists.excludedLanguages,
		excludedFormats: lists.excludedFormats,
		viewAnyOf: viewAnyOf(filter.anyOf ?? [], lists),
		emptyFields: lists.emptyFields,
		excludedEmptyFields: lists.excludedEmptyFields,
		sequence: filter.sequence ?? null,
		readState: filter.readState ?? null,
		route: shelfRouteFilters(filter),
		...(nonFlat && filter.rules !== undefined ? { rules: filter.rules } : {}),
	};
};

/**
 * A shelf's saved definition as an expression, reading its flat fields and
 * the deprecated single-value fields when it has no rules yet.
 */
export const rulesFromShelfFilter = (filter: SmartShelfFilter): ShelfRules =>
	expressionFromState(
		filterStateFromShown(shownFromShelfFilter({ ...filter, rules: undefined })),
	);

/**
 * The route filters of the current view, as shelf filter fields. Ids are
 * library-local, so a shelf with any of them is scoped to `libraryId`.
 * `anyOf` and the None fields are left to the caller, which knows the
 * view's lists too.
 */
export const routeFiltersToShelf = (
	route: BookRouteFilters,
	libraryId: string | undefined,
): Pick<
	SmartShelfFilter,
	| "authorIds"
	| "seriesIds"
	| "tagIds"
	| "publisherIds"
	| "excludedAuthorIds"
	| "excludedSeriesIds"
	| "excludedTagIds"
	| "excludedPublisherIds"
	| "libraryId"
> => {
	const clean = cleanRoute(route);
	return {
		...(clean.authors !== undefined && { authorIds: clean.authors }),
		...(clean.series !== undefined && { seriesIds: clean.series }),
		...(clean.tags !== undefined && { tagIds: clean.tags }),
		...(clean.publishers !== undefined && { publisherIds: clean.publishers }),
		...(clean.notAuthors !== undefined && {
			excludedAuthorIds: clean.notAuthors,
		}),
		...(clean.notSeries !== undefined && {
			excludedSeriesIds: clean.notSeries,
		}),
		...(clean.notTags !== undefined && { excludedTagIds: clean.notTags }),
		...(clean.notPublishers !== undefined && {
			excludedPublisherIds: clean.notPublishers,
		}),
		...(hasRouteFilters(clean) && libraryId !== undefined && { libraryId }),
	};
};

/**
 * Whether a shelf belongs in this library; shelves without ids are global,
 * and an unknown library (the web app's served library has no local id) keeps
 * every shelf its store loaded for it.
 */
export const shelfInLibrary = (
	filter: SmartShelfFilter,
	libraryId: string | undefined,
): boolean =>
	filter.libraryId === undefined ||
	libraryId === undefined ||
	filter.libraryId === libraryId;

/**
 * This library's shelves, in the order they were made: the sidebar's order,
 * which every list of shelves keeps.
 */
export const libraryShelves = <TShelf extends { filter: SmartShelfFilter }>(
	shelves: readonly TShelf[],
	libraryId: string | undefined,
): TShelf[] =>
	shelves.filter((shelf) => shelfInLibrary(shelf.filter, libraryId));

/** Whether the current route shows exactly the shelf's route filters. */
export const shelfMatchesRoute = (
	filter: SmartShelfFilter,
	route: BookRouteFilters,
): boolean => {
	if (route.rules !== undefined) {
		const shelfRules = filter.rules ?? rulesFromShelfFilter(filter);
		return sameExpression(shelfRules, route.rules);
	}
	if (filter.rules !== undefined && !isFlatExpression(filter.rules))
		return false;
	return sameRoute(shelfRouteFilters(filter), route);
};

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const ROUTE_FILTER_FIELDS: readonly ShelfFilterField[] = [
	"authors",
	"series",
	"tags",
	"publishers",
	"languages",
	"formats",
	"status",
	"sequence",
];

const SHELF_VERBS: readonly ShelfFilterVerb[] = [
	"is",
	"isNot",
	"allOf",
	"anyOf",
	"noneOf",
];

const isShelfConditionValue = (value: unknown): value is ShelfRuleCondition =>
	isRecord(value) &&
	value.kind === "condition" &&
	typeof value.field === "string" &&
	(ROUTE_FILTER_FIELDS as readonly string[]).includes(value.field) &&
	typeof value.verb === "string" &&
	(SHELF_VERBS as readonly string[]).includes(value.verb) &&
	Array.isArray(value.values) &&
	value.values.every(
		(entry) => typeof entry === "string" || typeof entry === "number",
	);

const isShelfGroupValue = (value: unknown): value is ShelfRuleGroup =>
	isRecord(value) &&
	value.kind === "group" &&
	(value.match === "all" || value.match === "any") &&
	Array.isArray(value.items) &&
	value.items.every(isShelfConditionValue);

const isShelfRulesValue = (value: unknown): value is ShelfRules =>
	isRecord(value) &&
	(value.match === "all" || value.match === "any") &&
	Array.isArray(value.items) &&
	value.items.every(
		(item) => isShelfConditionValue(item) || isShelfGroupValue(item),
	);

const rulesFromSearchValue = (value: unknown): ShelfRules | undefined => {
	if (value === undefined || value === null) return undefined;
	if (typeof value === "string") {
		try {
			const parsed: unknown = JSON.parse(value);
			return isShelfRulesValue(parsed) ? parsed : undefined;
		} catch {
			return undefined;
		}
	}
	return isShelfRulesValue(value) ? value : undefined;
};

/**
 * Read the route's filters out of an untyped search object: lists, or the
 * single `author_id`-style values of links from before lists. A `rules`
 * param holds a non-flat expression as compact JSON and wins over the flat
 * params.
 */
export const routeFiltersFromSearch = (search: unknown): BookRouteFilters => {
	const raw = (search ?? {}) as Record<string, unknown>;
	const rules = rulesFromSearchValue(raw.rules);
	if (rules !== undefined) {
		const scope = isRouteScope(raw.scope) ? raw.scope : undefined;
		if (scope === undefined) return cleanRoute({ rules });
		const scoped =
			scope === "authors" ? strings(raw[scope]) : integers(raw[scope]);
		return cleanRoute({ rules, scope, [scope]: scoped });
	}
	return cleanRoute({
		authors: [...strings(raw.authors), ...strings(raw.author_id)],
		series: [...integers(raw.series), ...integers(raw.series_id)],
		tags: [...integers(raw.tags), ...integers(raw.tag_id)],
		publishers: [...integers(raw.publishers), ...integers(raw.publisher_id)],
		notAuthors: strings(raw.notAuthors),
		notSeries: integers(raw.notSeries),
		notTags: integers(raw.notTags),
		notPublishers: integers(raw.notPublishers),
		anyOf: strings(raw.anyOf).filter(isRouteFilterKind),
		empty: strings(raw.empty).filter(isRouteFilterKind),
		notEmpty: strings(raw.notEmpty).filter(isRouteFilterKind),
		...(isRouteScope(raw.scope) ? { scope: raw.scope } : {}),
	});
};

/** What the page shows now, as a shelf would save it. */
export interface ShownView {
	query: string;
	sortOrder: SmartShelfFilter["sortOrder"];
	hideRead: boolean;
	languages?: string[];
	formats?: string[];
	excludedLanguages?: string[];
	excludedFormats?: string[];
	/** Of the view's own lists, languages and formats, those set to any. */
	viewAnyOf?: ShelfListField[];
	/** Of languages and formats, those where None is on ("is None"). */
	emptyFields?: ViewListField[];
	/** Of languages and formats, those where None is left out. */
	excludedEmptyFields?: ViewListField[];
	sequence?: SmartShelfFilter["sequence"];
	readState?: SmartShelfFilter["readState"];
	route: BookRouteFilters;
	/** A non-flat expression (top-level any or a group), when there is one. */
	rules?: ShelfRules;
}

/** A ShownView's flat fields as a SmartShelfFilter, before rules. */
const flatShelfFilterOf = (
	shown: ShownView,
	libraryId: string | undefined,
): SmartShelfFilter => {
	const route = cleanRoute(shown.route);
	return {
		query: shown.query,
		sortOrder: shown.sortOrder,
		hideRead: shown.hideRead,
		languages: shown.languages ?? [],
		formats: shown.formats ?? [],
		excludedLanguages: shown.excludedLanguages ?? [],
		excludedFormats: shown.excludedFormats ?? [],
		sequence: shown.sequence ?? null,
		readState: shown.readState ?? null,
		anyOf: [
			...(route.anyOf ?? []),
			...viewAnyOf(shown.viewAnyOf ?? [], {
				languages: shown.languages ?? [],
				formats: shown.formats ?? [],
				emptyFields: shown.emptyFields ?? [],
			}),
		],
		...routeFiltersToShelf(route, libraryId),
		...noneFields(route, shown),
	};
};

/** Whether the page shows something other than the shelf as saved. */
export const shelfEdited = (
	filter: SmartShelfFilter,
	shown: ShownView,
): boolean => {
	const savedRules = filter.rules ?? rulesFromShelfFilter(filter);
	const shownRules =
		shown.rules ?? rulesFromShelfFilter(flatShelfFilterOf(shown, undefined));
	if (
		!sameExpression(savedRules, shownRules) ||
		filter.query !== shown.query ||
		filter.sortOrder !== shown.sortOrder
	)
		return true;
	return (
		isFlatExpression(shownRules) && !shelfMatchesRoute(filter, shown.route)
	);
};

/**
 * Everything a shelf saves of what the page shows, ready to store: the
 * rules (the source of truth from schema v5), and the flat fields when the
 * rules are flat so older versions still filter the shelf the same way.
 */
export const shelfFilterOf = (
	shown: ShownView,
	libraryId: string | undefined,
): SmartShelfFilter => {
	const flat = flatShelfFilterOf(shown, libraryId);
	const rules = shown.rules ?? rulesFromShelfFilter(flat);
	if (isFlatExpression(rules)) {
		return { ...flat, rules };
	}
	const hasStatus = rulesHasField(rules, "status");
	const hasSequence = rulesHasField(rules, "sequence");
	return {
		query: shown.query,
		sortOrder: shown.sortOrder,
		hideRead: hasStatus ? false : shown.hideRead,
		languages: [],
		formats: [],
		excludedLanguages: [],
		excludedFormats: [],
		sequence: hasSequence ? null : (shown.sequence ?? null),
		readState: hasStatus ? null : (shown.readState ?? null),
		anyOf: [],
		...(rulesUseLibraryIds(rules) && libraryId !== undefined && { libraryId }),
		rules,
	};
};

/** The default Unread shelf a library with none starts with. */
export const defaultUnreadFilter = (): SmartShelfFilter => ({
	query: "",
	sortOrder: "authorAz",
	hideRead: true,
	rules: {
		match: "all",
		items: [
			{
				kind: "condition",
				field: "status",
				verb: "is",
				values: ["Unread"],
			},
		],
	},
});

/** The fields where None is on or left out, as a shelf saves them. */
const noneFields = (
	route: BookRouteFilters,
	shown: ShownView,
): Pick<SmartShelfFilter, "emptyFields" | "excludedEmptyFields"> => {
	const empty = [...(route.empty ?? []), ...(shown.emptyFields ?? [])];
	const notEmpty = [
		...(route.notEmpty ?? []),
		...(shown.excludedEmptyFields ?? []),
	];
	return {
		...(empty.length > 0 && { emptyFields: empty }),
		...(notEmpty.length > 0 && { excludedEmptyFields: notEmpty }),
	};
};

/**
 * A shelf's filter from its stored rules, with the flat fields derived from
 * flat rules so the existing shelf view logic reads the same as before.
 */
export const shelfFilterFromRules = (
	rules: ShelfRules,
	base: Pick<SmartShelfFilter, "query" | "sortOrder" | "hideRead"> & {
		includedBookIds?: string[];
		excludedBookIds?: string[];
		libraryId?: string;
	},
): SmartShelfFilter => {
	const members = {
		...(base.includedBookIds !== undefined &&
			base.includedBookIds.length > 0 && {
				includedBookIds: [...base.includedBookIds],
			}),
		...(base.excludedBookIds !== undefined &&
			base.excludedBookIds.length > 0 && {
				excludedBookIds: [...base.excludedBookIds],
			}),
		...(base.libraryId !== undefined && { libraryId: base.libraryId }),
	};
	const state = isFlatExpression(rules) ? stateFromExpression(rules) : null;
	if (state === null) {
		return {
			query: base.query,
			sortOrder: base.sortOrder,
			hideRead: base.hideRead,
			languages: [],
			formats: [],
			excludedLanguages: [],
			excludedFormats: [],
			sequence: null,
			readState: null,
			anyOf: [],
			...members,
			rules,
		};
	}
	const empty = [...(state.route.empty ?? []), ...state.view.emptyFields];
	const notEmpty = [
		...(state.route.notEmpty ?? []),
		...state.view.excludedEmptyFields,
	];
	return {
		query: base.query,
		sortOrder: base.sortOrder,
		hideRead: base.hideRead,
		languages: [...state.view.languages],
		formats: [...state.view.formats],
		excludedLanguages: [...state.view.excludedLanguages],
		excludedFormats: [...state.view.excludedFormats],
		sequence: state.view.sequence ?? null,
		readState: state.view.readState ?? null,
		anyOf: [...(state.route.anyOf ?? []), ...state.view.anyOf],
		...(empty.length > 0 && { emptyFields: empty }),
		...(notEmpty.length > 0 && { excludedEmptyFields: notEmpty }),
		...routeFiltersToShelf(state.route, base.libraryId),
		...members,
		rules,
	};
};
