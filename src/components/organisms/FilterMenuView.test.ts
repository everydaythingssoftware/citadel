import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { filterMenuActionRows } from "@/lib/filter-menu";
import { FilterMenuRowsView } from "./FilterMenuView";

const noop = () => {};
const render = (query: string, sourceLabel?: string) =>
	renderToStaticMarkup(
		createElement(FilterMenuRowsView, {
			query,
			onQueryChange: noop,
			onKeyDown: noop,
			listId: "list",
			rowId: (index: number) => `row-${index}`,
			rows: filterMenuActionRows(query, sourceLabel),
			highlighted: 0,
			onHighlight: noop,
			onChoose: noop,
			onClearGroup: noop,
			menuGroup: null,
			phone: false,
			autoFocus: false,
			isMac: true,
			onEditRules: noop,
		}),
	);

describe("FilterMenuRowsView", () => {
	it("names the footer Edit Shelf, as the shelf's menu does, with no ellipsis", () => {
		const html = render("");
		expect(html).toContain(">Edit Shelf<");
		expect(html).not.toContain("Edit shelf rules");
	});

	it("lists Add source… when typing finds it, without a divider above it alone", () => {
		const html = render("hard", "Add source…");
		expect(html).toContain("Add source…");
		expect(html).not.toContain("No filters match");
		expect(html).not.toContain("<hr");
	});
});
