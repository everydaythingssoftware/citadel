import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
