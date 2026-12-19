import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BookShelfPlacement } from "@/bindings";
import { BookShelves } from "./BookShelves";
import pill from "./Pill.module.css";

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
	it("lists each shelf by name, without the source that put the book there", () => {
		const html = renderToStaticMarkup(
			createElement(BookShelves, {
				placements,
				onOpenShelf: () => {},
			}),
		);
		expect(html).toContain("On shelves");
		expect(html).toContain("Favourites");
		expect(html).toContain("To read next");
		expect(html).not.toContain("from");
		expect(html).not.toContain("Hardcover");
		expect(html).not.toContain("hardcover.app");
	});

	it("makes the whole pill a link to the shelf", () => {
		const html = renderToStaticMarkup(
			createElement(BookShelves, {
				placements,
				onOpenShelf: () => {},
			}),
		);
		expect(html).toContain(
			`<a href="/shelves/s1" class="${pill.pill}" title="Favourites"><span class="${pill.label}">Favourites</span></a>`,
		);
	});

	it("keeps a long name whole for the tooltip and screen readers while the pill truncates it", () => {
		const long =
			"A shelf with a very long name that runs well past the drawer's width";
		const html = renderToStaticMarkup(
			createElement(BookShelves, {
				placements: [
					{ shelfId: "s3", shelfName: long, position: 0, source: null },
				],
				onOpenShelf: () => {},
			}),
		);
		expect(html).toContain(`<li class="${pill.item}">`);
		expect(html).toContain(`title="${long.replace("'", "&#x27;")}"`);
		expect(html).toContain(
			`<span class="${pill.label}">${long.replace("'", "&#x27;")}</span>`,
		);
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
