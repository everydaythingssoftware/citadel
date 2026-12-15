import { describe, expect, it } from "vitest";
import {
	EMPTY_CATALOG,
	type FilterCatalog,
	type FilterState,
	NO_VIEW_FILTER_STATE,
} from "./filter-conditions";
import {
	addCondition,
	condition,
	emptyExpression,
	expressionFromState,
	type FilterExpression,
	stateFromExpression,
} from "./filter-expression";
import {
	addOrGroup,
	conditionFromChip,
	dropFilterChip,
	expressionView,
	filterPickPath,
	isFlatExpression,
	pickValueInExpression,
	setConditionVerb,
	ungroup,
} from "./filter-groups";

const catalog: FilterCatalog = {
	...EMPTY_CATALOG,
	authors: [{ value: "a1", label: "Ursula K. Le Guin" }],
	tags: [
		{ value: 1, label: "Fantasy" },
		{ value: 2, label: "Romance" },
	],
};

describe("the grouped expression view", () => {
	const expression: FilterExpression = {
		match: "all",
		items: [
			{
				kind: "group",
				match: "any",
				items: [
					condition("authors", "is", ["a1"]),
					condition("tags", "is", [1]),
				],
			},
			condition("status", "is", ["Unread"]),
		],
	};

	it("builds path-carrying chips and groups", () => {
		const view = expressionView(expression, catalog);
		expect(view.items.map((item) => item.kind)).toEqual(["group", "condition"]);
		expect(view.chips.map((chip) => chip.label)).toEqual([
			"Author is Ursula K. Le Guin",
			"Tag is Fantasy",
			"Status is Unread",
		]);
		expect(view.chips[0]?.path).toEqual({ item: 0, condition: 0 });
		expect(view.chips[2]?.path).toEqual({ item: 1 });
		expect(isFlatExpression(expression)).toBe(false);
		expect(isFlatExpression(emptyExpression())).toBe(true);
	});

	it("scopes new condition picks to a group", () => {
		const at = filterPickPath(expression, 0);
		expect(at).toEqual({ item: 0, condition: 2 });
		expect(filterPickPath(expression, null)).toEqual({ item: 2 });
		expect(filterPickPath(emptyExpression(), null)).toBeNull();
	});

	it("adds, merges and toggles values in a group and at the top", () => {
		let next = pickValueInExpression(expression, "tags", 2, "include", 0);
		expect(next.items[0]).toMatchObject({
			items: [
				{ field: "authors" },
				{
					field: "tags",
					verb: "anyOf",
					values: [1, 2],
				},
			],
		});
		next = pickValueInExpression(next, "tags", 2, "include", 0);
		expect(next.items[0]).toMatchObject({
			items: [{ field: "authors" }, { field: "tags", values: [1] }],
		});
		next = pickValueInExpression(next, "tags", 1, "include", 0);
		expect(next.items[0]).toMatchObject({ items: [{ field: "authors" }] });
	});

	it("changes a condition's verb and ungroups", () => {
		const changed = setConditionVerb(
			expression,
			{ item: 0, condition: 1 },
			"allOf",
		);
		expect(changed.items[0]).toMatchObject({
			items: [{ field: "authors" }, { field: "tags", verb: "allOf" }],
		});
		expect(ungroup(expression, 0).items.map((item) => item.kind)).toEqual([
			"condition",
			"condition",
			"condition",
		]);
	});
});

describe("dragging chips into filters groups", () => {
	const tags = condition("tags", "is", [1]);
	const authors = condition("authors", "is", ["a1"]);
	const flat: FilterExpression = addCondition(
		addCondition(emptyExpression(), tags),
		authors,
	);

	it("combines two top-level chips into a new or group", () => {
		const view = expressionView(flat, catalog);
		const sourceChip = view.chips[0];
		const targetChip = view.chips[1];
		if (sourceChip === undefined || targetChip === undefined)
			throw new Error("missing chips");
		const source = { condition: conditionFromChip(sourceChip) };
		const next = dropFilterChip(flat, source, {
			kind: "chip",
			path: targetChip.path,
			condition: conditionFromChip(targetChip),
		});
		expect(next).toEqual({
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [authors, tags],
				},
			],
		});
	});

	it("moves chips into and out of a group tray", () => {
		const grouped: FilterExpression = {
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [tags],
				},
				authors,
			],
		};
		const into = dropFilterChip(
			grouped,
			{ path: { item: 1 }, condition: authors },
			{ kind: "group", item: 0 },
		);
		expect(into.items).toHaveLength(1);
		expect(into.items[0]).toMatchObject({
			kind: "group",
			items: [{ field: "tags" }, { field: "authors" }],
		});
		const out = dropFilterChip(
			into,
			{ path: { item: 0, condition: 0 }, condition: tags },
			{ kind: "top" },
		);
		expect(out.items.map((item) => item.kind)).toEqual(["group", "condition"]);
		expect(out.items[1]).toEqual(tags);
	});

	it("moves a chip out onto a top-level chip and drops the empty group", () => {
		const grouped: FilterExpression = {
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [tags],
				},
				authors,
			],
		};
		const next = dropFilterChip(
			grouped,
			{ path: { item: 0, condition: 0 }, condition: tags },
			{ kind: "chip", path: { item: 1 }, condition: authors },
		);
		expect(next.items).toEqual([authors, tags]);
	});
});

describe("adding, ungrouping and clearing groups", () => {
	const authors = condition("authors", "is", ["a1"]);
	const tags = condition("tags", "is", [1]);

	it("puts a new empty group at the front", () => {
		const flat = addCondition(emptyExpression(), tags);
		const next = addOrGroup(flat);
		expect(next.match).toBe("all");
		expect(next.items[0]).toEqual({
			kind: "group",
			match: "any",
			items: [],
		});
		expect(next.items[1]).toEqual(tags);
	});

	it("keeps every condition on ungroup, and Clear leaves only a fresh group", () => {
		let expression = addOrGroup(emptyExpression());
		expression = addCondition(expression, authors, 0);
		expression = addCondition(expression, tags, 0);
		const ungrouped = ungroup(expression, 0);
		expect(ungrouped.items).toEqual([authors, tags]);
		expect(stateFromExpression(ungrouped)).toEqual({
			route: { authors: ["a1"], tags: [1] },
			view: NO_VIEW_FILTER_STATE,
		});
		const cleared = emptyExpression();
		expect(cleared.items).toEqual([]);
		expect(stateFromExpression(cleared)).toEqual({
			route: {},
			view: NO_VIEW_FILTER_STATE,
		});
		expect(addOrGroup(cleared)).toEqual({
			match: "all",
			items: [{ kind: "group", match: "any", items: [] }],
		});
	});

	it("folds duplicate-field conditions together when ungrouping", () => {
		let expression = addOrGroup(emptyExpression());
		expression = addCondition(expression, condition("tags", "is", [1]), 0);
		expression = addCondition(expression, condition("tags", "is", [2]), 0);
		const ungrouped = ungroup(expression, 0);
		expect(ungrouped.items).toEqual([
			condition("tags", "is", [1]),
			condition("tags", "is", [2]),
		]);
		expect(stateFromExpression(ungrouped)).toEqual({
			route: { tags: [1, 2] },
			view: NO_VIEW_FILTER_STATE,
		});
	});

	it("drops an empty group when its last value is unticked", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [{ kind: "group", match: "any", items: [tags] }, authors],
		};
		const next = pickValueInExpression(expression, "tags", 1, "include", 0);
		expect(next.items).toEqual([authors]);
	});
});

describe("flat state still yields an expression", () => {
	it("is flat for ordinary filters", () => {
		const state: FilterState = {
			route: { tags: [1] },
			view: NO_VIEW_FILTER_STATE,
		};
		const expression = expressionFromState(state);
		expect(isFlatExpression(expression)).toBe(true);
		expect(expressionView(expression, catalog).chips[0]?.path).toEqual({
			item: 0,
		});
	});
});

describe("dragging the last chip out of a group", () => {
	const authors = condition("authors", "is", ["a1"]);
	const tags = condition("tags", "is", [1]);
	const formats = condition("formats", "is", ["EPUB"]);

	it("removes the empty source group when dragged to the top level", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [{ kind: "group", match: "any", items: [authors] }, formats],
		};
		const next = dropFilterChip(
			expression,
			{ path: { item: 0, condition: 0 }, condition: authors },
			{ kind: "top" },
		);
		expect(next.items).toEqual([formats, authors]);
	});

	it("removes the empty source group when dragged into another group", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [
				{ kind: "group", match: "any", items: [authors] },
				{ kind: "group", match: "any", items: [tags] },
			],
		};
		const next = dropFilterChip(
			expression,
			{ path: { item: 0, condition: 0 }, condition: authors },
			{ kind: "group", item: 1 },
		);
		expect(next.items).toEqual([
			{ kind: "group", match: "any", items: [tags, authors] },
		]);
	});
});
