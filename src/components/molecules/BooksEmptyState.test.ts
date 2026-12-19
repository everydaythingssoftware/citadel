import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BooksEmptyState, type BooksEmptyStateProps } from "./BooksEmptyState";

const noop = () => {};
const render = (overrides: Partial<BooksEmptyStateProps> = {}) =>
	renderToStaticMarkup(
		createElement(BooksEmptyState, {
			emptyLibrary: false,
			query: "",
			emptyManualShelf: true,
			shelfActions: false,
			hiddenHint: "",
			onClearSearch: noop,
			onAddFilter: noop,
			onClearFilters: noop,
			...overrides,
		}),
	);

describe("BooksEmptyState on an empty shelf", () => {
	it("names both ways to fill it, with an action for each", () => {
		const html = render({
			sourceAction: { label: "Add source…", onChoose: noop },
		});
		expect(html).toContain("No books on this shelf yet");
		expect(html).toContain(
			"Add a filter or a source, or drag books here from All Books.",
		);
		expect(html).toContain(">Add filter<");
		expect(html).toContain(">Add source…<");
	});

	it("leaves sources out when there is no source action", () => {
		const html = render();
		expect(html).toContain("Add a filter, or drag books here from All Books.");
		expect(html).not.toContain("Add source");
	});
});
