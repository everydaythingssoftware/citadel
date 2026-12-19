import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import { bookMenuEntries } from "@/lib/book-menu";
import { emptySelection, selectAll, selectOnly } from "@/lib/book-selection";
import { isMenuItem, tidyEntries } from "@/lib/context-menu";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	bulkItems,
	bulkItemsThatFit,
	bulkMoreMenu,
	phoneBulkItems,
	selectionExcludesSourceBooks,
	shelfMenuEntries,
} from "./bulk-actions";

const noop = () => {};

const ALL = bookMenuEntries(
	{
		"book-open": noop,
		"book-mark-finished": noop,
		"book-delete": noop,
	},
	{ count: 3, allFinished: true, fileManagerName: "Finder" },
);

const shelf = (id: string, name: string): SmartShelf => ({
	id,
	name,
	filter: { query: "", sortOrder: "authorAz", hideRead: false },
});

const SHELVES = {
	shelves: [shelf("1", "French fantasy"), shelf("2", "Unread")],
	addToShelf: noop,
	removeFromShelf: null,
	excludesSourceBooks: false,
};

const labels = (entries: ReturnType<typeof bulkMoreMenu>) =>
	tidyEntries(entries).map((entry) => (isMenuItem(entry) ? entry.label : "—"));

describe("the selection bar", () => {
	it("reads Mark as finished, Add to shelf, Edit…, Delete…, sentence case", () => {
		expect(
			bulkItems(ALL, noop, SHELVES).map((item) => [
				item.kind,
				item.label,
				item.kind === "button" && item.destructive,
			]),
		).toEqual([
			["button", "Mark as unfinished", false],
			["menu", "Add to shelf", false],
			["button", "Edit…", false],
			["button", "Delete…", true],
		]);
	});

	it("lists the shelves under Add to shelf, greyed with none", () => {
		const [, add] = bulkItems(ALL, noop, SHELVES);
		expect(
			add?.kind === "menu" && add.items().map((entry) => entry.type),
		).toHaveLength(2);
		const [, none] = bulkItems(ALL, noop, { ...SHELVES, shelves: [] });
		expect(none?.kind === "menu" && none.disabled).toBe(true);
	});

	it("adds Remove from shelf on a shelf", () => {
		expect(
			bulkItems(ALL, noop, { ...SHELVES, removeFromShelf: noop }).map(
				(item) => item.label,
			),
		).toContain("Remove from shelf");
	});

	it("leaves out what this library can't do", () => {
		const entries = bookMenuEntries(
			{ "book-open": noop },
			{ count: 2, allFinished: false, fileManagerName: "Finder" },
		);
		expect(bulkItems(entries, null, SHELVES).map((item) => item.id)).toEqual([
			"add-to-shelf",
		]);
	});

	it("never copies titles", () => {
		const everything = bulkItems(ALL, noop, {
			...SHELVES,
			removeFromShelf: noop,
		});
		expect(
			labels(bulkMoreMenu(everything)).some((label) => /cop/i.test(label)),
		).toBe(false);
	});
});

describe("a phone's More menu", () => {
	it("holds every action, title case, Delete… set apart", () => {
		expect(
			labels(
				bulkMoreMenu(
					bulkItems(ALL, noop, { ...SHELVES, removeFromShelf: noop }),
				),
			),
		).toEqual([
			"Mark as Unfinished",
			"Add to Shelf",
			"Remove from Shelf",
			"Edit…",
			"—",
			"Delete…",
		]);
	});

	it("gives Add to Shelf its shelves as a submenu", () => {
		const add = bulkMoreMenu(bulkItems(ALL, noop, SHELVES)).find(
			(entry) => isMenuItem(entry) && entry.label === "Add to Shelf",
		);
		expect(add !== undefined && isMenuItem(add) && add.submenu).toHaveLength(2);
	});
});

describe("the books' shelf menu", () => {
	it("offers Add to Shelf and, on a shelf, Remove from Shelf", () => {
		expect(
			labels(shelfMenuEntries({ ...SHELVES, removeFromShelf: noop })),
		).toEqual(["Add to Shelf", "Remove from Shelf"]);
	});

	it("says Exclude from Shelf when a source matched any of the books", () => {
		expect(
			labels(
				shelfMenuEntries({
					...SHELVES,
					removeFromShelf: noop,
					excludesSourceBooks: true,
				}),
			),
		).toEqual(["Add to Shelf", "Exclude from Shelf"]);
	});
});

describe("the selection bar on a linked shelf", () => {
	it("reads Exclude from shelf for source books", () => {
		const exclude = bulkItems(ALL, noop, {
			...SHELVES,
			removeFromShelf: noop,
			excludesSourceBooks: true,
		}).find((item) => item.id === "remove-from-shelf");
		expect(exclude?.label).toBe("Exclude from shelf");
		expect(exclude?.menuLabel).toBe("Exclude from Shelf");
	});
});

describe("whether a selection excludes source books", () => {
	const book = (id: string) => ({ id }) as LibraryBook;
	const books = [book("1"), book("2"), undefined, book("4")];

	it("does when a selected book is source-matched", () => {
		expect(
			selectionExcludesSourceBooks(
				selectOnly(1, "2"),
				books,
				new Set(["2", "9"]),
			),
		).toBe(true);
	});

	it("doesn't for books added by hand only", () => {
		expect(
			selectionExcludesSourceBooks(selectOnly(0, "1"), books, new Set(["2"])),
		).toBe(false);
	});

	it("doesn't on a shelf without source books", () => {
		expect(
			selectionExcludesSourceBooks(selectAll(emptySelection), books, new Set()),
		).toBe(false);
	});

	it("assumes it does when the selection reaches unloaded books", () => {
		expect(
			selectionExcludesSourceBooks(
				selectAll(emptySelection),
				books,
				new Set(["99"]),
			),
		).toBe(true);
	});
});

describe("a phone's icon bar", () => {
	it("keeps the primary actions inline and Delete… folded", () => {
		const layout = phoneBulkItems(
			bulkItems(ALL, noop, { ...SHELVES, removeFromShelf: noop }),
		);
		expect(layout.inline.map((item) => item.label)).toEqual([
			"Mark as unfinished",
			"Add to shelf",
			"Remove from shelf",
			"Edit…",
		]);
		expect(layout.folded.map((item) => item.label)).toEqual(["Delete…"]);
	});

	it("folds nothing when only primary actions are available", () => {
		const entries = bookMenuEntries(
			{ "book-mark-finished": noop },
			{ count: 2, allFinished: false, fileManagerName: "Finder" },
		);
		const layout = phoneBulkItems(bulkItems(entries, noop, SHELVES));
		expect(layout.folded).toEqual([]);
		expect(layout.inline.map((item) => item.label)).toEqual([
			"Mark as finished",
			"Add to shelf",
			"Edit…",
		]);
	});
});

describe("fitting the bar's actions", () => {
	const widths = [120, 110, 140, 60, 80];
	it("shows every action when they fit", () => {
		expect(bulkItemsThatFit({ widths, room: 510, more: 40 })).toBe(5);
	});
	it("puts what doesn't fit behind More, keeping room for it", () => {
		// 120 + 110 + 140 = 370, and More's 40 makes 410.
		expect(bulkItemsThatFit({ widths, room: 420, more: 40 })).toBe(3);
		expect(bulkItemsThatFit({ widths, room: 400, more: 40 })).toBe(2);
	});
	it("can fold everything", () => {
		expect(bulkItemsThatFit({ widths, room: 100, more: 40 })).toBe(0);
	});
});
