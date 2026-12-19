import type {
	BookListField,
	BookSequence,
	FilterCondition as WireFilterCondition,
	FilterExpression as WireFilterExpression,
	FilterItem as WireFilterItem,
	FilterMatch as WireFilterMatch,
	ListOperator,
	ReadState,
} from "@/bindings";
import {
	EMPTY_CATALOG,
	type FilterField,
	type FilterState,
	type FilterValue,
	filterChips,
	isListField,
	isNoValue,
	LIST_FIELDS,
	type ListField,
	NO_VALUE,
	NO_VIEW_FILTER_STATE,
	normalizeNoneVerb,
	setSequence,
	setStatus,
	type Verb,
	withListFilter,
} from "@/lib/filter-conditions";
import type {
	ShelfRuleCondition,
	ShelfRuleGroup,
	ShelfRuleItem,
	ShelfRuleMatch,
	ShelfRules,
} from "@/lib/platform/settings/types";

/**
 * The grouped filter expression: a top-level all/any of conditions and at
 * most one level of groups (`MAX_GROUP_DEPTH = 1`). Flat filters are an
 * all-of expression of conditions, one per chip.
 */

export type FilterMatch = ShelfRuleMatch;
export type FilterCondition = ShelfRuleCondition;
export type FilterGroup = ShelfRuleGroup;
export type FilterItem = ShelfRuleItem;
export type FilterExpression = ShelfRules;

export const MAX_GROUP_DEPTH = 1;

const DEPTH_ERROR = "A filter group can't hold another group";

/** Where a condition sits: a top-level item, or inside a group. */
export interface FilterPath {
	item: number;
	condition?: number;
}

export const isFilterGroup = (item: FilterItem): item is FilterGroup =>
	item.kind === "group";

export const isFilterCondition = (item: FilterItem): item is FilterCondition =>
	item.kind === "condition";

export const condition = (
	field: FilterField,
	verb: Verb,
	values: readonly FilterValue[],
): FilterCondition => ({
	kind: "condition",
	field,
	verb,
	values: [...values],
});

export const emptyExpression = (): FilterExpression => ({
	match: "all",
	items: [],
});

/**
 * The flat filter state as an expression: top-level all, one condition per
 * chip as `filterChips` makes them.
 */
export const expressionFromState = (state: FilterState): FilterExpression => ({
	match: "all",
	items: filterChips(state, EMPTY_CATALOG).map((chip) =>
		condition(chip.field, chip.verb, chip.values),
	),
});

const valueKey = (value: FilterValue): string =>
	`${typeof value}:${String(value)}`;

const uniqueValues = (values: readonly FilterValue[]): FilterValue[] => {
	const seen = new Set<string>();
	const result: FilterValue[] = [];
	for (const value of values) {
		const key = valueKey(value);
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(value);
	}
	return result;
};

const valueSetKey = (values: readonly FilterValue[]): string =>
	uniqueValues(values).map(valueKey).sort().join("\u0000");

const includesAllValues = (
	superset: readonly FilterValue[],
	subset: readonly FilterValue[],
): boolean => {
	const keys = new Set(superset.map(valueKey));
	return subset.every((value) => keys.has(valueKey(value)));
};

interface IncludedAccumulator {
	/** Values every top-level condition requires. */
	all: FilterValue[];
	/** Any-of sets that each require at least one value. */
	any: FilterValue[][];
}

const mergeIncluded = (
	accumulator: IncludedAccumulator | undefined,
): { included: FilterValue[]; any: boolean } | null => {
	if (accumulator === undefined) return { included: [], any: false };
	const all = uniqueValues(accumulator.all);
	const allKeys = new Set(all.map(valueKey));
	const anySets = new Map<string, FilterValue[]>();
	for (const group of accumulator.any) {
		const values = uniqueValues(group);
		if (values.length === 0) continue;
		// Requiring an all-of value that the any-of set holds already
		// satisfies the any-of set.
		if (values.some((value) => allKeys.has(valueKey(value)))) continue;
		anySets.set(valueSetKey(values), values);
	}
	// A broader any-of says no more than a narrower one it contains: "any of
	// A or B" beside "any of A" is just "any of A".
	const minimal = [...anySets.entries()].filter(
		([key, values]) =>
			![...anySets.entries()].some(
				([otherKey, other]) =>
					otherKey !== key && includesAllValues(values, other),
			),
	);
	if (minimal.length === 0) return { included: all, any: false };
	if (minimal.length > 1) return null;
	if (all.length > 0) return null;
	const values = minimal[0]?.[1] ?? [];
	return { included: values, any: true };
};

/**
 * The filter state an expression stands for when it is flat (top-level all
 * of conditions, no group), else `null`. Several conditions on one field
 * fold into its list, keeping every condition where the flat model can
 * express the result. The place is not in an expression.
 */
export const stateFromExpression = (
	expression: FilterExpression,
): FilterState | null => {
	if (expression.match !== "all") return null;
	const included = new Map<ListField, IncludedAccumulator>();
	const excluded = new Map<ListField, FilterValue[]>();
	let state: FilterState = {
		route: {},
		view: { ...NO_VIEW_FILTER_STATE },
	};
	let seenStatus: ReadState | null = null;
	let seenSequence: BookSequence | null = null;
	for (const item of expression.items) {
		if (item.kind === "group") return null;
		if (item.field === "status") {
			if (item.verb !== "is" || item.values.length !== 1) return null;
			const [value] = item.values;
			if (value !== "Read" && value !== "Unread") return null;
			if (seenStatus !== null) {
				if (seenStatus !== value) return null;
				continue;
			}
			seenStatus = value;
			state = setStatus(state, value);
			continue;
		}
		if (item.field === "sequence") {
			if (item.verb !== "is" || item.values.length !== 1) return null;
			const [value] = item.values;
			if (
				value !== "FirstInSeries" &&
				value !== "InSeries" &&
				value !== "Standalone"
			) {
				return null;
			}
			if (seenSequence !== null) {
				if (seenSequence !== value) return null;
				continue;
			}
			seenSequence = value;
			state = setSequence(state, value);
			continue;
		}
		if (!isListField(item.field) || item.values.length === 0) return null;
		const include =
			item.verb === "is" || item.verb === "allOf" || item.verb === "anyOf";
		const exclude = item.verb === "isNot" || item.verb === "noneOf";
		if (!include && !exclude) return null;
		if (include) {
			let entry = included.get(item.field);
			if (entry === undefined) {
				entry = { all: [], any: [] };
				included.set(item.field, entry);
			}
			const values = uniqueValues(item.values);
			if (item.verb === "anyOf" && values.length > 1) {
				entry.any.push(values);
			} else {
				entry.all.push(...values);
			}
		} else {
			const list = excluded.get(item.field) ?? [];
			list.push(...uniqueValues(item.values));
			excluded.set(item.field, list);
		}
	}
	for (const field of LIST_FIELDS) {
		const merged = mergeIncluded(included.get(field));
		const leftOut = uniqueValues(excluded.get(field) ?? []);
		if (merged === null) return null;
		if (merged.included.length === 0 && !merged.any && leftOut.length === 0)
			continue;
		state = withListFilter(state, field, {
			included: merged.included,
			excluded: leftOut,
			any: merged.any,
		});
	}
	return state;
};

/** Throws when a group holds a group, beyond `MAX_GROUP_DEPTH`. */
export const validateExpression = (expression: FilterExpression): void => {
	const checkItems = (items: readonly FilterItem[], depth: number): void => {
		for (const item of items) {
			if (item.kind !== "group") continue;
			if (depth + 1 > MAX_GROUP_DEPTH) throw new Error(DEPTH_ERROR);
			checkItems(item.items, depth + 1);
		}
	};
	checkItems(expression.items, 0);
};

const mapGroupAt = (
	expression: FilterExpression,
	groupItem: number,
	change: (group: FilterGroup) => FilterGroup | null,
): FilterExpression => {
	const target = expression.items[groupItem];
	if (target === undefined || target.kind !== "group") {
		throw new Error("No such filter group");
	}
	const next = change(target);
	return {
		...expression,
		items: expression.items.flatMap((item, index) =>
			index === groupItem && item.kind === "group"
				? next === null
					? []
					: [next]
				: [item],
		),
	};
};

/** A condition added at the top level, or inside the group at `groupItem`. */
export const addCondition = (
	expression: FilterExpression,
	next: FilterCondition,
	groupItem?: number,
): FilterExpression => {
	const result =
		groupItem === undefined
			? {
					...expression,
					items: [...expression.items, next],
				}
			: mapGroupAt(expression, groupItem, (group) => ({
					...group,
					items: [...group.items, next],
				}));
	validateExpression(result);
	return result;
};

/** A condition removed from the top level, or from a group. */
export const removeCondition = (
	expression: FilterExpression,
	path: FilterPath,
): FilterExpression => {
	const conditionIndex = path.condition;
	if (conditionIndex === undefined) {
		return {
			...expression,
			items: expression.items.filter((_, index) => index !== path.item),
		};
	}
	const result = mapGroupAt(expression, path.item, (group) => {
		const items = group.items.filter((_, index) => index !== conditionIndex);
		return items.length === 0 ? null : { ...group, items };
	});
	validateExpression(result);
	return result;
};

/** A top-level item (condition or group) removed. */
export const removeItem = (
	expression: FilterExpression,
	item: number,
): FilterExpression => removeCondition(expression, { item });

/** A condition replaced in place. */
export const updateCondition = (
	expression: FilterExpression,
	path: FilterPath,
	next: FilterCondition,
): FilterExpression => {
	const at = path.condition ?? path.item;
	const replace = (items: FilterItem[]): FilterItem[] =>
		items.map((item, index) =>
			index === at && item.kind === "condition" ? next : item,
		);
	if (path.condition === undefined) {
		return {
			...expression,
			items: replace(expression.items),
		};
	}
	const result = mapGroupAt(expression, path.item, (group) => ({
		...group,
		items: replace(group.items),
	}));
	validateExpression(result);
	return result;
};

/** A new empty group at the top level (at `at`, or at the end). */
export const addGroup = (
	expression: FilterExpression,
	match: FilterMatch = "all",
	at?: number,
): FilterExpression => {
	const items = [...expression.items];
	const index =
		at === undefined ? items.length : Math.max(0, Math.min(at, items.length));
	items.splice(index, 0, { kind: "group", match, items: [] });
	const result: FilterExpression = { ...expression, items };
	validateExpression(result);
	return result;
};

/** The top-level match, or a group's match at `groupItem`. */
export const setMatch = (
	expression: FilterExpression,
	match: FilterMatch,
	groupItem?: number,
): FilterExpression =>
	groupItem === undefined
		? { ...expression, match }
		: mapGroupAt(expression, groupItem, (group) => ({ ...group, match }));

const canonicalCondition = (item: FilterCondition): FilterCondition => ({
	kind: "condition",
	field: item.field,
	verb: item.verb,
	values: [...item.values].sort((a, b) => {
		const left = `${typeof a}:${String(a)}`;
		const right = `${typeof b}:${String(b)}`;
		return left < right ? -1 : left > right ? 1 : 0;
	}),
});

const canonicalItem = (item: FilterItem): FilterItem =>
	item.kind === "group"
		? {
				kind: "group",
				match: item.match,
				items: canonicalItems(item.items),
			}
		: canonicalCondition(item);

const canonicalItems = (items: readonly FilterItem[]): FilterItem[] =>
	items.map(canonicalItem).sort((a, b) => {
		const left = JSON.stringify(a);
		const right = JSON.stringify(b);
		return left < right ? -1 : left > right ? 1 : 0;
	});

/** The expression with items and values sorted, for stable cache keys. */
export const canonicalExpression = (
	expression: FilterExpression,
): FilterExpression => ({
	match: expression.match,
	items: canonicalItems(expression.items),
});

/** Whether two expressions say the same thing, regardless of order. */
export const sameExpression = (
	a: FilterExpression,
	b: FilterExpression,
): boolean =>
	JSON.stringify(canonicalExpression(a)) ===
	JSON.stringify(canonicalExpression(b));

const LIST_TO_BOOK_FIELD: Record<ListField, BookListField> = {
	authors: "Authors",
	series: "Series",
	tags: "Tags",
	publishers: "Publishers",
	languages: "Languages",
	formats: "Formats",
};

const wireMatch = (match: FilterMatch): WireFilterMatch =>
	match === "any" ? "Any" : "All";

const operatorForVerb = (verb: Verb): ListOperator => {
	switch (verb) {
		case "is":
		case "allOf":
			return "AllOf";
		case "anyOf":
			return "AnyOf";
		case "isNot":
		case "noneOf":
			return "NoneOf";
		default:
			throw new Error(`Unknown filter verb ${String(verb)}`);
	}
};

const wireCondition = (item: FilterCondition): WireFilterCondition => {
	if (item.field === "status") {
		const [value] = item.values;
		if (value !== "Read" && value !== "Unread") {
			throw new Error("A status condition needs Read or Unread");
		}
		return { field: "ReadState", state: value as ReadState };
	}
	if (item.field === "sequence") {
		const [value] = item.values;
		if (
			value !== "FirstInSeries" &&
			value !== "InSeries" &&
			value !== "Standalone"
		) {
			throw new Error("A sequence condition needs a place in series");
		}
		return { field: "Sequence", sequence: value as BookSequence };
	}
	if (!isListField(item.field)) {
		throw new Error(`Unknown filter field ${String(item.field)}`);
	}
	const none = item.values.some(isNoValue);
	const values = item.values.filter((value) => !isNoValue(value));
	const operator = operatorForVerb(normalizeNoneVerb(item.verb, item.values));
	return {
		field: "List",
		list: LIST_TO_BOOK_FIELD[item.field],
		operator,
		values,
		none,
	};
};

const wireConditionItem = (item: FilterCondition): WireFilterItem => ({
	kind: "Condition",
	...wireCondition(item),
});

const wireItem = (item: FilterItem): WireFilterItem => {
	if (item.kind === "condition") return wireConditionItem(item);
	if (item.items.some((child) => child.kind === "group")) {
		throw new Error(DEPTH_ERROR);
	}
	return {
		kind: "Group",
		match: wireMatch(item.match),
		items: item.items.map((child) =>
			child.kind === "group"
				? (() => {
						throw new Error(DEPTH_ERROR);
					})()
				: wireConditionItem(child),
		),
	};
};

/** The binding's wire `FilterExpression` for a frontend expression. */
export const toRules = (expression: FilterExpression): WireFilterExpression => {
	validateExpression(expression);
	return {
		match: wireMatch(expression.match),
		items: expression.items.map(wireItem),
	};
};

const LIST_FROM_BOOK_FIELD: Record<BookListField, ListField> = {
	Authors: "authors",
	Series: "series",
	Tags: "tags",
	Publishers: "publishers",
	Languages: "languages",
	Formats: "formats",
};

const matchFromWire = (match: WireFilterMatch): FilterMatch =>
	match === "Any" ? "any" : "all";

const wireListCondition = (
	field: ListField,
	operator: ListOperator,
	wireValues: readonly FilterValue[],
	none: boolean,
): FilterCondition => {
	const values: FilterValue[] = [...wireValues];
	if (none) values.push(NO_VALUE);
	if (operator === "AllOf" && none && wireValues.length > 0) {
		throw new Error(
			"A filter condition can't require None together with values using all of",
		);
	}
	const verb: Verb =
		operator === "AnyOf"
			? "anyOf"
			: operator === "NoneOf"
				? wireValues.length > 1 || (none && wireValues.length > 0)
					? "noneOf"
					: "isNot"
				: values.length > 1
					? "allOf"
					: "is";
	return condition(field, verb, values);
};

const wireConditionFromRules = (item: WireFilterCondition): FilterCondition => {
	if (item.field === "ReadState") {
		return condition("status", "is", [item.state]);
	}
	if (item.field === "Sequence") {
		return condition("sequence", "is", [item.sequence]);
	}
	const field = LIST_FROM_BOOK_FIELD[item.list];
	if (field === undefined) {
		throw new Error(`Unknown filter field ${String(item.list)}`);
	}
	return wireListCondition(
		field,
		item.operator,
		item.values ?? [],
		item.none ?? false,
	);
};

const wireItemFromRules = (item: WireFilterItem): FilterItem => {
	if (item.kind === "Condition") {
		return wireConditionFromRules(item);
	}
	if (item.kind === "Group") {
		return {
			kind: "group",
			match: matchFromWire(item.match),
			items: item.items.map(wireItemFromRules),
		};
	}
	throw new Error("Unknown filter item");
};

/** The frontend `ShelfRules` expression for the binding's wire shape. */
export const fromRules = (wire: WireFilterExpression): FilterExpression => {
	const expression: FilterExpression = {
		match: matchFromWire(wire.match),
		items: (wire.items ?? []).map(wireItemFromRules),
	};
	validateExpression(expression);
	return expression;
};
