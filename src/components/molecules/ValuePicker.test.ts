import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { condition, type FilterExpression } from "@/lib/filter-expression";
import { filterPickPath, pickValueInExpression } from "@/lib/filter-groups";
import { pickerAnswerKey, pickerScope } from "@/lib/filter-values";
import type { ValuePickerModel } from "@/lib/hooks/use-value-picker";
import { ValuePicker } from "./ValuePicker";

const picker = (overrides: Partial<ValuePickerModel>): ValuePickerModel => ({
	label: "Tag",
	single: false,
	query: "",
	setQuery: () => {},
	rows: { pinned: [], rest: [], more: false },
	loading: false,
	flat: [],
	highlighted: null,
	setHighlighted: () => {},
	rowId: (index) => `row-${index}`,
	listId: "list",
	toggle: () => {},
	onKeyDown: () => {},
	...overrides,
});

describe("ValuePicker group scope", () => {
	it("keeps the initial atKey when picking adds a condition to an open group", () => {
		const expression: FilterExpression = {
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [condition("tags", "is", [1])],
				},
			],
		};
		const initialAt = filterPickPath(expression, 0);
		const scope = pickerScope(initialAt);
		const keyBefore = pickerAnswerKey("scope", "tags", null, scope);

		const picked = pickValueInExpression(
			expression,
			"authors",
			"a1",
			"include",
			0,
		);
		const nextAt = filterPickPath(picked, 0);
		expect(nextAt).not.toEqual(initialAt);
		// The open picker's frozen scope keeps its first key and list scope.
		expect(scope.at).toEqual(initialAt);
		expect(pickerAnswerKey("scope", "tags", null, scope)).toBe(keyBefore);
		// Recomputing from the changed expression would fire a new request.
		expect(
			pickerAnswerKey("scope", "tags", null, pickerScope(nextAt)),
		).not.toBe(keyBefore);
	});
});

describe("ValuePicker empty states", () => {
	it("shows a calm loading area instead of No matches while values load", () => {
		const html = renderToStaticMarkup(
			createElement(ValuePicker, { picker: picker({ loading: true }) }),
		);
		expect(html).not.toContain("No matches");
		expect(html).toContain('aria-busy="true"');
		expect(html).toContain('aria-label="Loading values"');
	});

	it("says No matches once the values are in and none match", () => {
		const html = renderToStaticMarkup(
			createElement(ValuePicker, { picker: picker({ loading: false }) }),
		);
		expect(html).toContain("No matches");
		expect(html).not.toContain('aria-busy="true"');
	});
});
