import { describe, expect, it } from "vitest";
import type { FilterExpression as WireFilterExpression } from "@/bindings";
import {
	addValue,
	EMPTY_CATALOG,
	type FilterState,
	NO_VALUE,
	NO_VIEW_FILTER_STATE,
	pickValue,
	setSequence,
	setVerb,
	VERB,
} from "./filter-conditions";
import {
	addCondition,
	addGroup,
	canonicalExpression,
	condition,
	emptyExpression,
	type FilterExpression,
	expressionFromState,
	fromRules,
	MAX_GROUP_DEPTH,
	removeCondition,
	removeItem,
	sameExpression,
	setMatch,
	stateFromExpression,
	toRules,
	updateCondition,
	validateExpression,
} from "./filter-expression";

const empty: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };

describe("flat state and expressions", () => {
	const state = pickValue(
		addValue(
			addValue(
				setVerb(
					addValue(addValue(empty, "tags", 1), "tags", 2),
					"tags",
					"include",
					VERB.anyOf,
				),
				"languages",
				"fra",
			),
			"formats",
			NO_VALUE,
		),
		"status",
		"Unread",
	);
	const withSequence = setSequence(state, "FirstInSeries");
	const withExclusion = addValue(withSequence, "series", 3, "exclude");

	it("makes flat state an all-of expression, one condition per chip", () => {
		const expression = expressionFromState(withExclusion);
		expect(expression.match).toBe("all");
		expect(expression.items).toEqual([
			{
				kind: "condition",
				field: "series",
				verb: "isNot",
				values: [3],
			},
			{
				kind: "condition",
				field: "tags",
				verb: "anyOf",
				values: [1, 2],
			},
			{
				kind: "condition",
				field: "languages",
				verb: "is",
				values: ["fra"],
			},
			{
				kind: "condition",
				field: "formats",
				verb: "is",
				values: [NO_VALUE],
			},
			{
				kind: "condition",
				field: "status",
				verb: "is",
				values: ["Unread"],
			},
			{
				kind: "condition",
				field: "sequence",
				verb: "is",
				values: ["FirstInSeries"],
			},
		]);
	});

	it("round-trips a flat expression back to the same state", () => {
		for (const flat of [
			empty,
			state,
			withSequence,
			withExclusion,
			pickValue(empty, "series", NO_VALUE),
			addValue(empty, "tags", NO_VALUE, "exclude"),
			addValue(pickValue(empty, "tags", NO_VALUE), "tags", 1),
		]) {
			const back = stateFromExpression(expressionFromState(flat));
			expect(back).not.toBeNull();
			expect(back).toEqual(flat);
		}
	});

	it("returns null for non-flat expressions", () => {
		const conditionItem = condition("tags", "anyOf", [1, 2]);
		expect(
			stateFromExpression({ match: "any", items: [conditionItem] }),
		).toBeNull();
		expect(
			stateFromExpression({
				match: "all",
				items: [
					{
						kind: "group",
						match: "any",
						items: [conditionItem],
					},
				],
			}),
		).toBeNull();
		expect(
			stateFromExpression({
				match: "all",
				items: [condition("status", "isNot", ["Read"])],
			}),
		).toBeNull();
	});

	it("coerces None with values to any-of on the wire, keeping None alone all-of", () => {
		const both = toRules(
			expressionFromState(
				pickValue(addValue(empty, "tags", 1), "tags", NO_VALUE),
			),
		);
		expect(both.items?.[0]).toEqual({
			kind: "Condition",
			field: "List",
			list: "Tags",
			operator: "AnyOf",
			values: [1],
			none: true,
		});
		const none = toRules(
			expressionFromState(pickValue(empty, "series", NO_VALUE)),
		);
		expect(none.items?.[0]).toEqual({
			kind: "Condition",
			field: "List",
			list: "Series",
			operator: "AllOf",
			values: [],
			none: true,
		});
	});
});

describe("editing an expression", () => {
	const tags = condition("tags", "anyOf", [1, 2]);
	const fantasy = condition("tags", "is", [3]);

	it("adds and removes conditions and groups", () => {
		let expression = addCondition(emptyExpression(), tags);
		expect(expression.items).toEqual([tags]);
		expression = addCondition(expression, fantasy);
		expect(expression.items).toHaveLength(2);
		expression = addGroup(expression, "any");
		expect(expression.items.at(-1)).toEqual({
			kind: "group",
			match: "any",
			items: [],
		});
		expression = addCondition(expression, fantasy, 2);
		expect(expression.items[2]).toEqual({
			kind: "group",
			match: "any",
			items: [fantasy],
		});
		expression = removeCondition(expression, { item: 2, condition: 0 });
		expect(expression.items).toEqual([tags, fantasy]);
		expression = removeItem(expression, 1);
		expect(expression.items).toEqual([tags]);
	});

	it("removes an empty group when its last condition is removed", () => {
		const grouped = addCondition(
			addGroup(addCondition(emptyExpression(), tags), "any"),
			fantasy,
			1,
		);
		const next = removeCondition(grouped, { item: 1, condition: 0 });
		expect(next).toEqual({ match: "all", items: [tags] });
	});

	it("updates conditions, sets matches and adds into groups", () => {
		const base = addGroup(
			addCondition(addCondition(emptyExpression(), tags), fantasy),
			"all",
		);
		let expression = setMatch(base, "any");
		expect(expression.match).toBe("any");
		expression = setMatch(expression, "any", 2);
		expect(expression.items[2]).toMatchObject({ match: "any" });
		expression = updateCondition(
			expression,
			{ item: 0 },
			{
				...tags,
				values: [9],
			},
		);
		expect(expression.items[0]).toEqual({ ...tags, values: [9] });
		expression = addCondition(expression, fantasy, 2);
		expect(expression.items[2]).toMatchObject({
			match: "any",
			items: [fantasy],
		});
		expression = updateCondition(
			expression,
			{ item: 2, condition: 0 },
			{
				...fantasy,
				values: [4],
			},
		);
		expect(expression.items[2]).toMatchObject({ items: [{ values: [4] }] });
		expect(expression.items.map((item) => item.kind)).toEqual([
			"condition",
			"condition",
			"group",
		]);
	});

	it("enforces the one-level depth limit", () => {
		expect(MAX_GROUP_DEPTH).toBe(1);
		const nested = {
			match: "all" as const,
			items: [
				{
					kind: "group" as const,
					match: "any" as const,
					items: [
						{
							kind: "group" as const,
							match: "all" as const,
							items: [tags],
						},
					],
				},
			],
		};
		expect(() => validateExpression(nested)).toThrow(
			"A filter group can't hold another group",
		);
		expect(() => toRules(nested)).toThrow(
			"A filter group can't hold another group",
		);
	});
});

describe("wire rules and shelf rules", () => {
	it("produces the binding's FilterExpression with tagged conditions and groups", () => {
		const expression = {
			match: "any" as const,
			items: [
				condition("status", "is", ["Read"]),
				condition("sequence", "is", ["InSeries"]),
				{
					kind: "group" as const,
					match: "all" as const,
					items: [condition("tags", "isNot", [5])],
				},
			],
		};
		expect(toRules(expression)).toEqual({
			match: "Any",
			items: [
				{ kind: "Condition", field: "ReadState", state: "Read" },
				{
					kind: "Condition",
					field: "Sequence",
					sequence: "InSeries",
				},
				{
					kind: "Group",
					match: "All",
					items: [
						{
							kind: "Condition",
							field: "List",
							list: "Tags",
							operator: "NoneOf",
							values: [5],
							none: false,
						},
					],
				},
			],
		});
	});

	it("compares settings-owned shelf rules with the same expression", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [
				condition("tags", "anyOf", [1, 2]),
				{
					kind: "group",
					match: "any",
					items: [condition("languages", "is", ["fra"])],
				},
			],
		};
		expect(sameExpression(expression, expression)).toBe(true);
		expect(sameExpression(expression, { ...expression, match: "any" })).toBe(
			false,
		);
	});

	it("canonicalizes value and item order for stable keys", () => {
		const a = {
			match: "all" as const,
			items: [
				condition("tags", "anyOf", [2, 1]),
				condition("languages", "is", ["fra"]),
			],
		};
		const b = {
			match: "all" as const,
			items: [
				condition("languages", "is", ["fra"]),
				condition("tags", "anyOf", [1, 2]),
			],
		};
		expect(canonicalExpression(a)).toEqual(canonicalExpression(b));
		expect(EMPTY_CATALOG.tags).toEqual([]);
	});
});

describe("fromRules round-trips stored wire rules", () => {
	const list = (
		field: "Tags" | "Authors" | "Languages" | "Formats" | "Series",
		operator: "AllOf" | "AnyOf" | "NoneOf",
		values: (string | number)[],
		none: boolean,
	) => ({
		kind: "Condition" as const,
		field: "List" as const,
		list: field,
		operator,
		values,
		none,
	});
	const wires: WireFilterExpression[] = [
		{ match: "All" as const, items: [] },
		{
			match: "All" as const,
			items: [
				{
					kind: "Condition" as const,
					field: "ReadState" as const,
					state: "Read" as const,
				},
			],
		},
		{
			match: "Any" as const,
			items: [
				{
					kind: "Condition" as const,
					field: "ReadState" as const,
					state: "Unread" as const,
				},
			],
		},
		{
			match: "All" as const,
			items: [
				{
					kind: "Condition" as const,
					field: "Sequence" as const,
					sequence: "FirstInSeries" as const,
				},
			],
		},
		{
			match: "All" as const,
			items: [
				{
					kind: "Condition" as const,
					field: "Sequence" as const,
					sequence: "InSeries" as const,
				},
				{
					kind: "Condition" as const,
					field: "Sequence" as const,
					sequence: "Standalone" as const,
				},
			],
		},
		{ match: "All", items: [list("Tags", "AllOf", [7], false)] },
		{ match: "All", items: [list("Tags", "AllOf", [1, 2], false)] },
		{ match: "All", items: [list("Series", "AllOf", [], true)] },
		{ match: "All", items: [list("Authors", "AnyOf", ["a1"], false)] },
		{ match: "All", items: [list("Authors", "AnyOf", ["a1", "a2"], false)] },
		{ match: "All", items: [list("Languages", "AnyOf", [], true)] },
		{ match: "All", items: [list("Languages", "AnyOf", ["fra", "eng"], true)] },
		{ match: "All", items: [list("Formats", "NoneOf", ["PDF"], false)] },
		{
			match: "All",
			items: [list("Formats", "NoneOf", ["PDF", "MOBI"], false)],
		},
		{ match: "All", items: [list("Formats", "NoneOf", [], true)] },
		{ match: "All", items: [list("Tags", "NoneOf", [5, 6], true)] },
		{
			match: "Any" as const,
			items: [
				list("Tags", "AnyOf", [1, 2], false),
				{
					kind: "Group" as const,
					match: "All" as const,
					items: [
						list("Languages", "NoneOf", ["fra"], false),
						{
							kind: "Condition" as const,
							field: "ReadState" as const,
							state: "Read" as const,
						},
					],
				},
				{
					kind: "Group" as const,
					match: "Any" as const,
					items: [list("Formats", "AllOf", ["EPUB"], false)],
				},
			],
		},
	];

	it.each(wires)("maps wire rules back and forth losslessly: %j", (wire) => {
		const back = fromRules(wire);
		expect(toRules(back)).toEqual(wire);
		expect(fromRules(toRules(back))).toEqual(back);
	});

	it("round-trips every frontend condition verb and group shape", () => {
		const expression: FilterExpression = {
			match: "any",
			items: [
				condition("status", "is", ["Unread"]),
				condition("sequence", "is", ["Standalone"]),
				condition("tags", "is", [1]),
				condition("tags", "isNot", [2]),
				condition("tags", "allOf", [3, 4]),
				condition("tags", "anyOf", [5, 6]),
				condition("tags", "noneOf", [7, 8]),
				condition("series", "is", [NO_VALUE]),
				condition("languages", "isNot", [NO_VALUE]),
				condition("languages", "anyOf", [NO_VALUE, "fra"]),
				{
					kind: "group",
					match: "all",
					items: [
						condition("authors", "is", ["a1"]),
						condition("formats", "noneOf", [NO_VALUE, "PDF"]),
					],
				},
			],
		};
		const wire = toRules(expression);
		const back = fromRules(wire);
		expect(toRules(back)).toEqual(wire);
		expect(sameExpression(back, expression)).toBe(true);
	});

	it("rejects nested groups and invalid None with AllOf", () => {
		expect(() =>
			fromRules({
				match: "All",
				items: [
					{
						kind: "Group",
						match: "Any",
						items: [
							{
								kind: "Group",
								match: "All",
								items: [],
							},
						],
					},
				],
			}),
		).toThrow("A filter group can't hold another group");
		expect(() =>
			fromRules({
				match: "All",
				items: [list("Tags", "AllOf", [1], true)],
			}),
		).toThrow("require None together with values using all of");
	});
});
