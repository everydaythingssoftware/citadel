import {
	conditionChip,
	type FilterCatalog,
	type FilterChipModel,
	type FilterField,
	type FilterValue,
	isListField,
	normalizeNoneVerb,
	POLARITY,
	type Polarity,
	polarityOfVerb,
	type Verb,
	VERB,
} from "@/lib/filter-conditions";
import {
	addCondition,
	addGroup,
	condition,
	type FilterCondition,
	type FilterExpression,
	type FilterGroup,
	type FilterItem,
	type FilterPath,
	isFilterCondition,
	isFilterGroup,
	removeCondition,
	updateCondition,
	validateExpression,
} from "@/lib/filter-expression";

/**
 * The UI's pure view of a grouped filter expression: condition chips with
 * their paths, drag-and-drop edits, and picks scoped to a group. The engine
 * (filter-expression) keeps the expression shape; these helpers turn it
 * into chips and make the edits the filter bar asks for.
 */

export const isFlatExpression = (expression: FilterExpression): boolean =>
	expression.match === "all" &&
	expression.items.every((item) => isFilterCondition(item));

export interface ExpressionConditionItem {
	kind: "condition";
	item: number;
	path: FilterPath;
	condition: FilterCondition;
	chip: FilterChipModel;
}

export interface ExpressionGroupChip {
	condition: FilterCondition;
	chip: FilterChipModel;
	conditionIndex: number;
	path: FilterPath;
}

export interface ExpressionGroupItem {
	kind: "group";
	item: number;
	path: FilterPath;
	group: FilterGroup;
	chips: ExpressionGroupChip[];
}

export type ExpressionItemView = ExpressionConditionItem | ExpressionGroupItem;

export interface ExpressionView {
	items: ExpressionItemView[];
	/** Every condition chip, in expression order. */
	chips: FilterChipModel[];
}

/** A place on a place page, so its own field stays all-of. */
export interface ExpressionPlace {
	field: FilterField;
	value: FilterValue;
}

const pathKey = (path: FilterPath): string =>
	path.condition === undefined
		? `${path.item}`
		: `${path.item}:${path.condition}`;

const conditionKey = (
	channel: string,
	item: FilterCondition,
	path: FilterPath,
): string =>
	`${channel}:${pathKey(path)}:${item.field}:${polarityOfVerb(item.verb)}`;

/** One level of condition chips, in order, with paths attached. */
export const expressionView = (
	expression: FilterExpression,
	catalog: FilterCatalog,
	place: ExpressionPlace | null = null,
): ExpressionView => {
	const items: ExpressionItemView[] = [];
	const chips: FilterChipModel[] = [];
	expression.items.forEach((item, itemIndex) => {
		if (isFilterCondition(item)) {
			const path: FilterPath = { item: itemIndex };
			const chip = conditionChip(
				item,
				catalog,
				conditionKey("top", item, path),
				{
					path,
					holdsPlace: place?.field === item.field,
				},
			);
			items.push({
				kind: "condition",
				item: itemIndex,
				path,
				condition: item,
				chip,
			});
			chips.push(chip);
			return;
		}
		const groupChips: ExpressionGroupChip[] = [];
		item.items.forEach((child, conditionIndex) => {
			if (!isFilterCondition(child)) return;
			const path: FilterPath = {
				item: itemIndex,
				condition: conditionIndex,
			};
			const chip = conditionChip(
				child,
				catalog,
				conditionKey("group", child, path),
				{
					path,
					holdsPlace: place?.field === child.field,
				},
			);
			groupChips.push({ condition: child, chip, conditionIndex, path });
			chips.push(chip);
		});
		items.push({
			kind: "group",
			item: itemIndex,
			path: { item: itemIndex },
			group: item,
			chips: groupChips,
		});
	});
	return { items, chips };
};

/** The fold's joining word for a match choice: "and" for all, "or" for any. */
export const matchWord = (match: "all" | "any"): "and" | "or" =>
	match === "all" ? "and" : "or";

const verbFor = (polarity: Polarity, count: number): Verb => {
	if (polarity === POLARITY.include) return count > 1 ? VERB.anyOf : VERB.is;
	return count > 1 ? VERB.noneOf : VERB.isNot;
};

const normalizeCondition = (item: FilterCondition): FilterCondition => {
	if (!isListField(item.field)) return item;
	const verb = normalizeNoneVerb(item.verb, item.values);
	return verb === item.verb ? item : { ...item, verb };
};

/** Adds or removes one value in a condition; null when nothing is left. */
const toggleValueInCondition = (
	item: FilterCondition,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity,
): FilterCondition | null => {
	if (field === "status" || field === "sequence") {
		if (
			item.field === field &&
			item.values.length === 1 &&
			item.values[0] === value
		)
			return null;
		return condition(field, VERB.is, [value]);
	}
	if (!isListField(field)) return item;
	if (item.field !== field)
		return condition(field, verbFor(polarity, 1), [value]);
	const currentPolarity = polarityOfVerb(item.verb);
	if (currentPolarity !== polarity)
		return condition(field, verbFor(polarity, 1), [value]);
	const existing = item.values.includes(value);
	const values = existing
		? item.values.filter((entry) => entry !== value)
		: [...item.values, value];
	if (values.length === 0) return null;
	let verb = item.verb;
	if (!existing) {
		if (item.values.length === 1) verb = verbFor(polarity, 2);
	} else if (values.length === 1) {
		verb = polarity === POLARITY.include ? VERB.is : VERB.isNot;
	}
	return normalizeCondition({ ...item, verb, values });
};

export const conditionAtPath = (
	expression: FilterExpression,
	path: FilterPath,
): FilterCondition | null => {
	const item = expression.items[path.item];
	if (item === undefined) return null;
	if (path.condition === undefined)
		return isFilterCondition(item) ? item : null;
	if (!isFilterGroup(item)) return null;
	const child = item.items[path.condition];
	return child !== undefined && isFilterCondition(child) ? child : null;
};

/** A condition's verb changed in place, keeping its values. */
export const setConditionVerb = (
	expression: FilterExpression,
	path: FilterPath,
	verb: Verb,
): FilterExpression => {
	const current = conditionAtPath(expression, path);
	if (current === null || !isListField(current.field)) return expression;
	const next = normalizeCondition({ ...current, verb });
	return updateCondition(expression, path, next);
};

/** A value ticked or unticked in an existing condition (a chip's picker). */
export const toggleConditionValue = (
	expression: FilterExpression,
	path: FilterPath,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity,
): FilterExpression => {
	const current = conditionAtPath(expression, path);
	if (current === null) return expression;
	const next = toggleValueInCondition(current, field, value, polarity);
	if (next === null) return removeCondition(expression, path);
	return updateCondition(expression, path, next);
};

const matchingConditionIndex = (
	items: readonly FilterItem[],
	field: FilterField,
	polarity: Polarity,
): number =>
	items.findIndex(
		(child) =>
			isFilterCondition(child) &&
			child.field === field &&
			("status" === field ||
				"sequence" === field ||
				polarityOfVerb(child.verb) === polarity),
	);

const newCondition = (
	field: FilterField,
	value: FilterValue,
	polarity: Polarity,
): FilterCondition =>
	field === "status" || field === "sequence"
		? condition(field, VERB.is, [value])
		: condition(field, verbFor(polarity, 1), [value]);

/** Where the one condition for `field` and polarity sits, if any. */
export const expressionConditionPath = (
	expression: FilterExpression,
	field: FilterField,
	polarity: Polarity,
	groupItem: number | null = null,
): FilterPath | null => {
	if (isFlatExpression(expression) && groupItem === null) return null;
	if (groupItem !== null) {
		const item = expression.items[groupItem];
		if (item === undefined || !isFilterGroup(item)) return null;
		const index = matchingConditionIndex(item.items, field, polarity);
		return index === -1 ? null : { item: groupItem, condition: index };
	}
	const index = matchingConditionIndex(expression.items, field, polarity);
	return index === -1 ? null : { item: index };
};

/** A value picked at the top level or into a group, merging into its condition. */
export const pickValueInExpression = (
	expression: FilterExpression,
	field: FilterField,
	value: FilterValue,
	polarity: Polarity,
	groupItem?: number,
): FilterExpression => {
	let items: readonly FilterItem[] = expression.items;
	if (groupItem !== undefined) {
		const target = expression.items[groupItem];
		if (target === undefined || !isFilterGroup(target)) return expression;
		items = target.items;
	}
	const index = matchingConditionIndex(items, field, polarity);
	const current = index === -1 ? undefined : items[index];
	if (current === undefined || !isFilterCondition(current)) {
		const next = newCondition(field, value, polarity);
		return groupItem === undefined
			? addCondition(expression, next)
			: addCondition(expression, next, groupItem);
	}
	const path: FilterPath =
		groupItem === undefined
			? { item: index }
			: { item: groupItem, condition: index };
	const next = toggleValueInCondition(current, field, value, polarity);
	return next === null
		? removeCondition(expression, path)
		: updateCondition(expression, path, next);
};

/**
 * The `at` path value lists use while picking: inside a group, the group's
 * next condition; at the top level of a grouped expression, its next item;
 * null for a flat expression (today's scope rule).
 */
export const filterPickPath = (
	expression: FilterExpression,
	groupItem: number | null = null,
): FilterPath | null => {
	if (groupItem !== null) {
		const item = expression.items[groupItem];
		if (item !== undefined && isFilterGroup(item))
			return { item: groupItem, condition: item.items.length };
		return null;
	}
	if (!isFlatExpression(expression)) return { item: expression.items.length };
	return null;
};

/** A new any ("or") group at the front of the top level, kept in view. */
export const addOrGroup = (expression: FilterExpression): FilterExpression =>
	addGroup(expression, FILTER_MATCH_ANY, 0);

const FILTER_MATCH_ANY = "any" as const;

/** A group's brackets removed, leaving every condition at the top level. */
export const ungroup = (
	expression: FilterExpression,
	groupItem: number,
): FilterExpression => {
	const item = expression.items[groupItem];
	if (item === undefined || !isFilterGroup(item)) return expression;
	const replacement = item.items.filter(isFilterCondition);
	const result: FilterExpression = {
		...expression,
		items: expression.items.flatMap((entry, index) =>
			index === groupItem ? replacement : [entry],
		),
	};
	validateExpression(result);
	return result;
};

const sameCondition = (a: FilterCondition, b: FilterCondition): boolean =>
	a.field === b.field &&
	a.verb === b.verb &&
	a.values.length === b.values.length &&
	a.values.every((value, index) => value === b.values[index]);

const findConditionPath = (
	expression: FilterExpression,
	condition: FilterCondition,
): FilterPath | null => {
	for (let itemIndex = 0; itemIndex < expression.items.length; itemIndex += 1) {
		const item = expression.items[itemIndex];
		if (item === undefined) continue;
		if (isFilterCondition(item)) {
			if (sameCondition(item, condition)) return { item: itemIndex };
			continue;
		}
		for (
			let conditionIndex = 0;
			conditionIndex < item.items.length;
			conditionIndex += 1
		) {
			const child = item.items[conditionIndex];
			if (
				child !== undefined &&
				isFilterCondition(child) &&
				sameCondition(child, condition)
			)
				return { item: itemIndex, condition: conditionIndex };
		}
	}
	return null;
};

export interface ChipDragSource {
	path?: FilterPath;
	condition: FilterCondition;
}

export type ChipDropTarget =
	| { kind: "group"; item: number }
	| { kind: "chip"; path?: FilterPath; condition?: FilterCondition }
	| { kind: "top" };

const resolveSourcePath = (
	expression: FilterExpression,
	source: ChipDragSource,
): FilterPath | null => {
	if (source.path !== undefined && conditionAtPath(expression, source.path))
		return source.path;
	return findConditionPath(expression, source.condition);
};

const resolveTargetPath = (
	expression: FilterExpression,
	target: { path?: FilterPath; condition?: FilterCondition },
): FilterPath | null => {
	if (target.path !== undefined && conditionAtPath(expression, target.path))
		return target.path;
	if (target.condition !== undefined)
		return findConditionPath(expression, target.condition);
	return null;
};

const cloneGroups = (items: readonly FilterItem[]): FilterItem[] =>
	items.map((item) =>
		isFilterGroup(item) ? { ...item, items: [...item.items] } : item,
	);

/** Two top-level conditions bracketed into a new "or" group at target. */
const groupTwoTopLevel = (
	expression: FilterExpression,
	sourceItem: number,
	targetItem: number,
): FilterExpression => {
	const source = expression.items[sourceItem];
	const target = expression.items[targetItem];
	if (
		source === undefined ||
		target === undefined ||
		!isFilterCondition(source) ||
		!isFilterCondition(target)
	)
		return expression;
	const items: FilterItem[] = [];
	expression.items.forEach((item, index) => {
		if (index === sourceItem) return;
		if (index === targetItem) {
			items.push({
				kind: "group",
				match: "any",
				items: [target, source],
			});
			return;
		}
		items.push(item);
	});
	const result: FilterExpression = { ...expression, items };
	validateExpression(result);
	return result;
};

const moveIntoGroup = (
	expression: FilterExpression,
	sourcePath: FilterPath,
	groupItem: number,
	insertAt?: number,
): FilterExpression => {
	const source = conditionAtPath(expression, sourcePath);
	if (source === null) return expression;
	const target = expression.items[groupItem];
	if (target === undefined || !isFilterGroup(target)) return expression;
	if (
		sourcePath.condition !== undefined &&
		sourcePath.item === groupItem &&
		insertAt === sourcePath.condition
	)
		return expression;
	const items = cloneGroups(expression.items);
	let removedSourceItem = false;
	if (sourcePath.condition === undefined) {
		items.splice(sourcePath.item, 1);
		removedSourceItem = true;
	} else {
		const group = items[sourcePath.item];
		if (group === undefined || !isFilterGroup(group)) return expression;
		group.items.splice(sourcePath.condition, 1);
		if (sourcePath.item !== groupItem && group.items.length === 0) {
			items.splice(sourcePath.item, 1);
			removedSourceItem = true;
		}
	}
	const adjusted =
		removedSourceItem && sourcePath.item < groupItem
			? groupItem - 1
			: groupItem;
	const group = items[adjusted];
	if (group === undefined || !isFilterGroup(group)) return expression;
	const at =
		insertAt === undefined
			? group.items.length
			: Math.max(0, Math.min(insertAt, group.items.length));
	group.items.splice(at, 0, source);
	const result: FilterExpression = { ...expression, items };
	validateExpression(result);
	return result;
};

const moveOutOfGroup = (
	expression: FilterExpression,
	sourcePath: FilterPath,
	insertAt: number,
): FilterExpression => {
	if (sourcePath.condition === undefined) return expression;
	const source = conditionAtPath(expression, sourcePath);
	if (source === null) return expression;
	const items = cloneGroups(expression.items);
	const group = items[sourcePath.item];
	if (group === undefined || !isFilterGroup(group)) return expression;
	group.items.splice(sourcePath.condition, 1);
	let targetIndex = insertAt;
	if (group.items.length === 0) {
		items.splice(sourcePath.item, 1);
		if (sourcePath.item < targetIndex) targetIndex -= 1;
	}
	const at = Math.max(0, Math.min(targetIndex, items.length));
	items.splice(at, 0, source);
	const result: FilterExpression = { ...expression, items };
	validateExpression(result);
	return result;
};

/**
 * Drags one chip onto another or onto a group tray. Top-level chips combine
 * into a new "or" group; a chip dropped on a group joins it; a chip dragged
 * out of a group onto a top-level chip moves to the top level beside it.
 */
export const dropFilterChip = (
	expression: FilterExpression,
	source: ChipDragSource,
	target: ChipDropTarget,
): FilterExpression => {
	const sourcePath = resolveSourcePath(expression, source);
	if (sourcePath === null) return expression;
	if (target.kind === "top") {
		if (sourcePath.condition === undefined) return expression;
		return moveOutOfGroup(expression, sourcePath, expression.items.length);
	}
	if (target.kind === "group") {
		const group = expression.items[target.item];
		if (group === undefined || !isFilterGroup(group)) return expression;
		if (sourcePath.condition !== undefined && sourcePath.item === target.item)
			return expression;
		return moveIntoGroup(expression, sourcePath, target.item);
	}
	const targetPath = resolveTargetPath(expression, target);
	if (targetPath === null) return expression;
	if (
		sourcePath.item === targetPath.item &&
		sourcePath.condition === targetPath.condition
	)
		return expression;
	if (targetPath.condition === undefined) {
		const targetItem = expression.items[targetPath.item];
		if (targetItem === undefined) return expression;
		if (isFilterGroup(targetItem))
			return moveIntoGroup(expression, sourcePath, targetPath.item);
		if (sourcePath.condition === undefined)
			return groupTwoTopLevel(expression, sourcePath.item, targetPath.item);
		return moveOutOfGroup(expression, sourcePath, targetPath.item + 1);
	}
	return moveIntoGroup(
		expression,
		sourcePath,
		targetPath.item,
		targetPath.condition,
	);
};

/** A chip's condition as a plain condition, for drag data. */
export const conditionFromChip = (chip: FilterChipModel): FilterCondition => ({
	kind: "condition",
	field: chip.field,
	verb: chip.verb,
	values: [...chip.values],
});
