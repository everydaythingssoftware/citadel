import type { BookSequence, ReadState } from "@/bindings";
import type { ShelfListField } from "@/lib/platform/settings/types";
import {
	type BookRouteFilters,
	cleanRoute,
	EXCLUDED_ROUTE_KEY,
	type RouteFilterKind,
	routeAnyOf,
	routeEmpty,
	routeExcluded,
	routeNotEmpty,
	routePlace,
	routeValues,
	type ViewListField,
	viewAnyOf,
} from "@/lib/route-filters";

/**
 * The filters as sentences: "Tag is Fantasy", "Language is not French",
 * "Tag is any of 3 tags". The route keeps authors, series, tags and
 * publishers; the view keeps the rest. Everything here is pure: it reads
 * both and gives back both, changed.
 */

/** A field whose values are a list: a book can match several. */
export type ListField = ShelfListField;

export const LIST_FIELDS: readonly ListField[] = [
	"authors",
	"series",
	"tags",
	"publishers",
	"languages",
	"formats",
];

/** Every field a chip can name. Status and place in series are one choice. */
export const FILTER_FIELD = {
	authors: "authors",
	series: "series",
	tags: "tags",
	publishers: "publishers",
	languages: "languages",
	formats: "formats",
	status: "status",
	sequence: "sequence",
} as const;

export type FilterField = (typeof FILTER_FIELD)[keyof typeof FILTER_FIELD];

/** The order fields are offered in, and chips are shown in. */
export const FILTER_FIELDS: readonly FilterField[] = [
	"authors",
	"series",
	"tags",
	"publishers",
	"languages",
	"formats",
	"status",
	"sequence",
];

/** An author's id, or a series', tag's or publisher's; a code or format. */
export type FilterValue = string | number;

/**
 * "None": having no value in the field, as one more of its values. No
 * id, code or format looks like it.
 */
export const NO_VALUE = ":none";

export const NO_VALUE_LABEL = "None";

export const isNoValue = (value: FilterValue): boolean => value === NO_VALUE;

export const POLARITY = { include: "include", exclude: "exclude" } as const;
export type Polarity = (typeof POLARITY)[keyof typeof POLARITY];

/** What a chip's verb says. */
export const VERB = {
	is: "is",
	isNot: "isNot",
	allOf: "allOf",
	anyOf: "anyOf",
	noneOf: "noneOf",
} as const;
export type Verb = (typeof VERB)[keyof typeof VERB];

const VERB_LABELS: Record<Verb, string> = {
	is: "is",
	isNot: "is not",
	allOf: "is all of",
	anyOf: "is any of",
	noneOf: "is none of",
};

export const verbLabel = (verb: Verb): string => VERB_LABELS[verb];

export const polarityOfVerb = (verb: Verb): Polarity =>
	verb === VERB.isNot || verb === VERB.noneOf
		? POLARITY.exclude
		: POLARITY.include;

/** None beside values cannot combine by all of them: it becomes any of. */
export const normalizeNoneVerb = (
	verb: Verb,
	values: readonly FilterValue[],
): Verb => {
	const hasNone = values.some(isNoValue);
	const hasOther = values.some((value) => !isNoValue(value));
	if (!hasNone || !hasOther) return verb;
	if (verb === VERB.is || verb === VERB.allOf) return VERB.anyOf;
	if (verb === VERB.isNot) return VERB.noneOf;
	return verb;
};

const VERB_ORDER: readonly Verb[] = [
	VERB.is,
	VERB.isNot,
	VERB.allOf,
	VERB.anyOf,
	VERB.noneOf,
];

/**
 * The operators a chip's operator menu lists: its own and those it can
 * change to, in a steady order. Fewer than two, and it is plain words.
 */
export const verbMenu = (chip: {
	verb: Verb;
	verbChoices: readonly Verb[];
}): Verb[] =>
	chip.verbChoices.length === 0
		? []
		: VERB_ORDER.filter(
				(verb) => verb === chip.verb || chip.verbChoices.includes(verb),
			);

const FIELD_NAMES: Record<FilterField, { one: string; many: string }> = {
	authors: { one: "Author", many: "authors" },
	series: { one: "Series", many: "series" },
	tags: { one: "Tag", many: "tags" },
	publishers: { one: "Publisher", many: "publishers" },
	languages: { one: "Language", many: "languages" },
	formats: { one: "Format", many: "formats" },
	status: { one: "Status", many: "statuses" },
	sequence: { one: "Place in series", many: "places" },
};

/** "Tag", as a chip and the Filter menu name the field. */
export const fieldLabel = (field: FilterField): string =>
	FIELD_NAMES[field].one;

/** "3 tags". */
export const valuesLabel = (field: FilterField, count: number): string =>
	`${count} ${count === 1 ? FIELD_NAMES[field].one.toLowerCase() : FIELD_NAMES[field].many}`;

export const isListField = (field: FilterField): field is ListField =>
	(LIST_FIELDS as readonly string[]).includes(field);

export const STATUS_VALUES: readonly ReadState[] = ["Unread", "Read"];

export const SEQUENCE_VALUES: readonly BookSequence[] = [
	"FirstInSeries",
	"InSeries",
	"Standalone",
];

export const SEQUENCE_LABELS: Record<BookSequence, string> = {
	FirstInSeries: "Start of a series",
	InSeries: "In a series",
	Standalone: "Not in a series",
};

/** What the view keeps of the filters (the library-view store's part). */
export interface ViewFilterState {
	hideRead: boolean;
	readState: ReadState | null;
	sequence: BookSequence | null;
	languages: readonly string[];
	formats: readonly string[];
	excludedLanguages: readonly string[];
	excludedFormats: readonly string[];
	anyOf: readonly ViewListField[];
	/** Of languages and formats, those where None is on. */
	emptyFields: readonly ViewListField[];
	/** Of languages and formats, those where None is left out. */
	excludedEmptyFields: readonly ViewListField[];
}

export const NO_VIEW_FILTER_STATE: ViewFilterState = {
	hideRead: false,
	readState: null,
	sequence: null,
	languages: [],
	formats: [],
	excludedLanguages: [],
	excludedFormats: [],
	anyOf: [],
	emptyFields: [],
	excludedEmptyFields: [],
};

export interface FilterState {
	route: BookRouteFilters;
	view: ViewFilterState;
	/**
	 * Filters about no place: every value is a filter, the first author or
	 * series included (a shelf's layer, which only narrows the shelf).
	 */
	placeless?: boolean;
}

/**
 * One list field's values, the ones left out, and how its values combine.
 * None ({@link NO_VALUE}) is one of them, first, when it is on.
 */
export interface ListFilter {
	included: readonly FilterValue[];
	excluded: readonly FilterValue[];
	any: boolean;
}

const isRouteKind = (field: ListField): field is RouteFilterKind =>
	field !== "languages" && field !== "formats";

const VIEW_EXCLUDED = {
	languages: "excludedLanguages",
	formats: "excludedFormats",
} as const;

const withNone = (
	on: boolean,
	values: readonly FilterValue[],
): readonly FilterValue[] => (on ? [NO_VALUE, ...values] : values);

export const listFilter = (state: FilterState, field: ListField): ListFilter =>
	isRouteKind(field)
		? {
				included: withNone(
					routeEmpty(state.route, field),
					routeValues(state.route, field),
				),
				excluded: withNone(
					routeNotEmpty(state.route, field),
					routeExcluded(state.route, field),
				),
				any: routeAnyOf(state.route, field),
			}
		: {
				included: withNone(
					state.view.emptyFields.includes(field),
					state.view[field],
				),
				excluded: withNone(
					state.view.excludedEmptyFields.includes(field),
					state.view[VIEW_EXCLUDED[field]],
				),
				any: state.view.anyOf.includes(field),
			};

const without = <TValue>(
	list: readonly TValue[],
	values: readonly TValue[],
): TValue[] => list.filter((value) => !values.includes(value));

const union = <TValue>(
	list: readonly TValue[],
	values: readonly TValue[],
): TValue[] => [...list, ...without(values, list)];

const toggled = <TField>(
	list: readonly TField[],
	field: TField,
	on: boolean,
): TField[] => [...without(list, [field]), ...(on ? [field] : [])];

/**
 * The state with one list field replaced, tidied as the route and view
 * are. None kept with other values combines by any: a book can't have no
 * value and a value too.
 */
export const withListFilter = (
	state: FilterState,
	field: ListField,
	list: ListFilter,
): FilterState => {
	const empty = list.included.some(isNoValue);
	const notEmpty = !empty && list.excluded.some(isNoValue);
	const included = list.included.filter((value) => !isNoValue(value));
	const excluded = list.excluded.filter((value) => !isNoValue(value));
	const any =
		list.any || normalizeNoneVerb(VERB.allOf, list.included) === VERB.anyOf;
	if (isRouteKind(field)) {
		const anyOf = without(state.route.anyOf ?? [], [field]);
		return {
			...state,
			route: cleanRoute({
				...state.route,
				[field]: included,
				[EXCLUDED_ROUTE_KEY[field]]: excluded,
				anyOf: any ? [...anyOf, field] : anyOf,
				empty: toggled(state.route.empty ?? [], field, empty),
				notEmpty: toggled(state.route.notEmpty ?? [], field, notEmpty),
			}),
		};
	}
	const languages = field === "languages" ? included : state.view.languages;
	const formats = field === "formats" ? included : state.view.formats;
	const anyOf = without(state.view.anyOf, [field]);
	const emptyFields = toggled(state.view.emptyFields, field, empty);
	return {
		...state,
		view: {
			...state.view,
			[field]: included as string[],
			[VIEW_EXCLUDED[field]]: excluded as string[],
			emptyFields,
			excludedEmptyFields: toggled(
				state.view.excludedEmptyFields,
				field,
				notEmpty,
			),
			anyOf: viewAnyOf(any ? [...anyOf, field] : anyOf, {
				languages: languages as string[],
				formats: formats as string[],
				emptyFields,
			}),
		},
	};
};

/**
 * The author, series, tag or publisher the page is about: its scope, not
 * a chip, never removed, and not offered as a filter.
 */
export interface PlaceValue {
	field: RouteFilterKind;
	value: FilterValue;
}

const PLACE_FIELD = {
	author: "authors",
	series: "series",
	tag: "tags",
	publisher: "publishers",
} as const;

export const placeValue = (route: BookRouteFilters): PlaceValue | null => {
	const place = routePlace(route);
	return place === undefined
		? null
		: { field: PLACE_FIELD[place.kind], value: place.id };
};

/** The route that holds only the page's place. */
export const placeRoute = (route: BookRouteFilters): BookRouteFilters => {
	const place = placeValue(route);
	if (place === null) return {};
	return {
		[place.field]: [place.value],
		...(route.scope === place.field ? { scope: route.scope } : {}),
	};
};

/** The state's place, unless it has none (a layer's filters). */
const statePlace = (state: FilterState): PlaceValue | null =>
	state.placeless === true ? null : placeValue(state.route);

const placeIn = (state: FilterState, field: FilterField): FilterValue[] => {
	const place = statePlace(state);
	return place !== null && place.field === field ? [place.value] : [];
};

/** A chip's values: its polarity's, less the place. */
export const chipValues = (
	state: FilterState,
	field: ListField,
	polarity: Polarity,
): FilterValue[] => {
	const list = listFilter(state, field);
	return without(
		polarity === POLARITY.include ? list.included : list.excluded,
		placeIn(state, field),
	);
};

/** A value moved into one polarity, and out of the other. */
export const addValue = (
	state: FilterState,
	field: ListField,
	value: FilterValue,
	polarity: Polarity = POLARITY.include,
): FilterState => {
	const list = listFilter(state, field);
	return withListFilter(
		state,
		field,
		polarity === POLARITY.include
			? {
					...list,
					included: union(list.included, [value]),
					excluded: without(list.excluded, [value]),
				}
			: {
					...list,
					included: without(list.included, [value]),
					excluded: union(list.excluded, [value]),
				},
	);
};

export const removeValue = (
	state: FilterState,
	field: ListField,
	value: FilterValue,
): FilterState => {
	if (placeIn(state, field).includes(value)) return state;
	const list = listFilter(state, field);
	return withListFilter(state, field, {
		...list,
		included: without(list.included, [value]),
		excluded: without(list.excluded, [value]),
	});
};

/** Ticking a value in a chip's picker: on in that polarity, or off. */
export const toggleValue = (
	state: FilterState,
	field: ListField,
	value: FilterValue,
	polarity: Polarity,
): FilterState =>
	chipValues(state, field, polarity).includes(value)
		? removeValue(state, field, value)
		: addValue(state, field, value, polarity);

/** Status: Unread is `hideRead`; Read is `readState`. Null turns it off. */
export const setStatus = (
	state: FilterState,
	status: ReadState | null,
): FilterState => ({
	...state,
	view: {
		...state.view,
		hideRead: status === "Unread",
		readState: status === "Read" ? "Read" : null,
	},
});

export const statusOf = (view: ViewFilterState): ReadState | null =>
	view.hideRead ? "Unread" : view.readState === "Read" ? "Read" : null;

export const setSequence = (
	state: FilterState,
	sequence: BookSequence | null,
): FilterState => ({ ...state, view: { ...state.view, sequence } });

/**
 * Choosing a value from the Filter menu or a picker: a list value is
 * ticked or unticked; status and place in series are one choice, so
 * choosing the one already on turns it off.
 */
export const pickValue = (
	state: FilterState,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity = POLARITY.include,
): FilterState => {
	if (field === FILTER_FIELD.status)
		return setStatus(
			state,
			statusOf(state.view) === value ? null : (value as ReadState),
		);
	if (field === FILTER_FIELD.sequence)
		return setSequence(
			state,
			state.view.sequence === value ? null : (value as BookSequence),
		);
	const next = toggleValue(state, field, value, polarity);
	// A second value ticked beside a first joins it by any of, as Linear's
	// filters do: ticking Steampunk, then Warfare, shows books with either.
	// The chip's operator changes it; a place's field only takes all of.
	const joinsByAny =
		polarity === POLARITY.include &&
		placeIn(state, field).length === 0 &&
		listFilter(state, field).included.length === 1 &&
		listFilter(next, field).included.length === 2;
	return joinsByAny
		? withListFilter(next, field, { ...listFilter(next, field), any: true })
		: next;
};

/** Whether a value is on in a field, in either polarity. */
export const valueOn = (
	state: FilterState,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity = POLARITY.include,
): boolean => {
	if (field === FILTER_FIELD.status) return statusOf(state.view) === value;
	if (field === FILTER_FIELD.sequence) return state.view.sequence === value;
	return chipValues(state, field, polarity).includes(value);
};

/** A chip's ×: every value it holds goes. */
export const removeChip = (
	state: FilterState,
	field: FilterField,
	polarity: Polarity,
): FilterState => {
	if (field === FILTER_FIELD.status) return setStatus(state, null);
	if (field === FILTER_FIELD.sequence) return setSequence(state, null);
	const list = listFilter(state, field);
	const place = placeIn(state, field);
	return withListFilter(
		state,
		field,
		polarity === POLARITY.include
			? { ...list, included: list.included.filter((v) => place.includes(v)) }
			: { ...list, excluded: [] },
	);
};

/**
 * A chip's verb chosen: is, all of and any of keep its values; is not and
 * none of leave them out. Moving them merges them with the other chip of
 * the field, if there is one.
 */
export const setVerb = (
	state: FilterState,
	field: ListField,
	polarity: Polarity,
	verb: Verb,
): FilterState => {
	const values = chipValues(state, field, polarity);
	const list = listFilter(state, field);
	const include =
		verb === VERB.is || verb === VERB.allOf || verb === VERB.anyOf;
	return withListFilter(
		state,
		field,
		include
			? {
					included: union(list.included, values),
					excluded: without(list.excluded, values),
					any:
						verb === VERB.anyOf ? true : verb === VERB.allOf ? false : list.any,
				}
			: {
					...list,
					included: without(list.included, values),
					excluded: union(list.excluded, values),
				},
	);
};

/** Every filter off; the place stays. */
export const clearFilters = (state: FilterState): FilterState => ({
	...state,
	route: state.placeless === true ? {} : placeRoute(state.route),
	view: NO_VIEW_FILTER_STATE,
});

/** A field's values as the Filter menu and the pickers name them. */
export interface FilterOptionEntry {
	value: FilterValue;
	label: string;
}

/** What each field can be set to, from the library's lists. */
export type FilterCatalog = Readonly<
	Record<FilterField, readonly FilterOptionEntry[]>
>;

export interface FilterChipModel {
	/** The field and polarity, e.g. "tags:exclude". */
	key: string;
	field: FilterField;
	polarity: Polarity;
	fieldLabel: string;
	verb: Verb;
	/** Verbs the verb control offers: none, one to switch to, or several. */
	verbChoices: readonly Verb[];
	values: readonly FilterValue[];
	/** Each value's name, in the order of `values`. */
	names: readonly string[];
	/** "Fantasy", or "3 tags". */
	valueLabel: string;
	/** Every value by name, e.g. "Fantasy, Space opera and Classic". */
	valueNames: string;
	/** The whole sentence, read aloud: "Tag is any of Fantasy and Classic". */
	label: string;
	/** Where a grouped expression's condition sits; absent on flat chips. */
	path?: { item: number; condition?: number };
}

const nameOf = (
	catalog: FilterCatalog,
	field: FilterField,
	value: FilterValue,
): string =>
	isNoValue(value)
		? NO_VALUE_LABEL
		: (catalog[field].find((entry) => entry.value === value)?.label ??
			(field === FILTER_FIELD.sequence
				? (SEQUENCE_LABELS[value as BookSequence] ?? String(value))
				: field === FILTER_FIELD.status
					? String(value)
					: fieldLabel(field)));

/** "A", "A and B", "A, B and C". */
export const listNames = (names: readonly string[]): string =>
	names.length <= 1
		? (names[0] ?? "")
		: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The verbs a several-value chip can take. */
const MANY_VERBS: readonly Verb[] = [VERB.allOf, VERB.anyOf, VERB.noneOf];

const chip = (
	field: FilterField,
	polarity: Polarity,
	verb: Verb,
	verbChoices: readonly Verb[],
	values: readonly FilterValue[],
	catalog: FilterCatalog,
): FilterChipModel => {
	const names = values.map((value) => nameOf(catalog, field, value));
	const valueLabel =
		values.length === 1 ? (names[0] ?? "") : valuesLabel(field, values.length);
	const valueNames = listNames(names);
	return {
		key: `${field}:${polarity}`,
		field,
		polarity,
		fieldLabel: fieldLabel(field),
		verb,
		verbChoices,
		values,
		names,
		valueLabel,
		valueNames,
		label: `${fieldLabel(field)} ${verbLabel(verb)} ${valueNames}`,
	};
};

/**
 * The chips for what is filtered, in the fields' order, a field's
 * included values before its left-out ones. One value reads "is" or "is
 * not", which its verb switches between; several read "is all of", "is
 * any of" or "is none of", which its verb chooses from. A list holding
 * the page's place can't be widened to any of: that would leave the place.
 * None among several kept values is any of, and can't be all of: no book
 * has no value and a value too.
 */
export const filterChips = (
	state: FilterState,
	catalog: FilterCatalog,
): FilterChipModel[] =>
	FILTER_FIELDS.flatMap((field): FilterChipModel[] => {
		if (field === FILTER_FIELD.status) {
			const status = statusOf(state.view);
			return status === null
				? []
				: [chip(field, POLARITY.include, VERB.is, [], [status], catalog)];
		}
		if (field === FILTER_FIELD.sequence) {
			const { sequence } = state.view;
			return sequence === null
				? []
				: [chip(field, POLARITY.include, VERB.is, [], [sequence], catalog)];
		}
		const holdsPlace = placeIn(state, field).length > 0;
		const many = holdsPlace
			? MANY_VERBS.filter((verb) => verb !== VERB.anyOf)
			: MANY_VERBS;
		const included = chipValues(state, field, POLARITY.include);
		const excluded = chipValues(state, field, POLARITY.exclude);
		const withNoValue = included.some(isNoValue);
		const any = listFilter(state, field).any && !holdsPlace;
		const keptVerbs = withNoValue
			? many.filter((verb) => verb !== VERB.allOf)
			: many;
		return [
			...(included.length === 0
				? []
				: [
						included.length === 1
							? chip(
									field,
									POLARITY.include,
									VERB.is,
									[VERB.isNot],
									included,
									catalog,
								)
							: chip(
									field,
									POLARITY.include,
									normalizeNoneVerb(any ? VERB.anyOf : VERB.allOf, included),
									keptVerbs,
									included,
									catalog,
								),
					]),
			...(excluded.length === 0
				? []
				: [
						excluded.length === 1
							? chip(
									field,
									POLARITY.exclude,
									VERB.isNot,
									[VERB.is],
									excluded,
									catalog,
								)
							: chip(
									field,
									POLARITY.exclude,
									VERB.noneOf,
									many,
									excluded,
									catalog,
								),
					]),
		];
	});

/**
 * A condition of a grouped expression as a chip, with the same wording as a
 * flat chip. `key` names it uniquely within the expression; `path` says
 * where it sits so edits go back to that condition.
 */
export const conditionChip = (
	item: {
		field: FilterField;
		verb: Verb;
		values: readonly FilterValue[];
	},
	catalog: FilterCatalog,
	key: string,
	options: {
		path?: FilterChipModel["path"];
		holdsPlace?: boolean;
	} = {},
): FilterChipModel => {
	const { field, values } = item;
	let base: FilterChipModel;
	if (field === FILTER_FIELD.status || field === FILTER_FIELD.sequence) {
		base = chip(
			field,
			POLARITY.include,
			VERB.is,
			[],
			values.length > 0 ? [values[0] as FilterValue] : [],
			catalog,
		);
	} else {
		const polarity = polarityOfVerb(item.verb);
		const holdsPlace = options.holdsPlace ?? false;
		const many = holdsPlace
			? MANY_VERBS.filter((verb) => verb !== VERB.anyOf)
			: MANY_VERBS;
		const withNoValue = values.some(isNoValue);
		const keptVerbs = withNoValue
			? many.filter((verb) => verb !== VERB.allOf)
			: many;
		const verb = normalizeNoneVerb(item.verb, values);
		const verbChoices: readonly Verb[] =
			polarity === POLARITY.include
				? values.length === 1
					? [VERB.isNot]
					: keptVerbs
				: values.length === 1
					? [VERB.is]
					: many;
		base = chip(field, polarity, verb, verbChoices, values, catalog);
	}
	return {
		...base,
		key,
		...(options.path !== undefined ? { path: options.path } : {}),
	};
};

/** Whether anything but the place filters the page. */
export const anyFilterOn = (state: FilterState): boolean =>
	filterChips(state, EMPTY_CATALOG).length > 0;

export const EMPTY_CATALOG: FilterCatalog = {
	authors: [],
	series: [],
	tags: [],
	publishers: [],
	languages: [],
	formats: [],
	status: [],
	sequence: [],
};
