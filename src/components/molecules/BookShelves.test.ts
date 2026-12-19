import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BookShelfPlacement } from "@/bindings";
import { BookShelves } from "./BookShelves";

const placements: BookShelfPlacement[] = [
	{
		shelfId: "s1",
		shelfName: "Favourites",
		position: 0,
		source: null,
	},
	{
		shelfId: "s2",
		shelfName: "To read next",
		position: 1,
		source: {
			source: "hardcover",
			feedId: "status:1",
			feedName: "Want to read",
			feedWebUrl: "https://hardcover.app/@reader/books/want-to-read",
			entryTitle: "Dune",
			entryWebUrl: "https://hardcover.app/books/dune",
		},
	},
];

describe("BookShelves", () => {
	it("shows plain shelves and source-linked shelves with the logo and no dot", () => {
		const html = renderToStaticMarkup(
			createElement(BookShelves, {
				placements,
				onOpenShelf: () => {},
			}),
		);
		expect(html).toContain("On shelves");
		expect(html).toContain("Favourites");
		expect(html).toContain("To read next");
		expect(html).toContain(", from ");
		expect(html).toContain('alt="Hardcover"');
		expect(html).toContain("Want to read");
		expect(html).toContain("https://hardcover.app/books/dune");
		expect(html).toContain("↗");
		expect(html).not.toContain("\u00b7");
	});

	it("renders nothing when the book is on no shelf", () => {
		const html = renderToStaticMarkup(
			createElement(BookShelves, {
				placements: [],
				onOpenShelf: () => {},
			}),
		);
		expect(html).toBe("");
	});
});
