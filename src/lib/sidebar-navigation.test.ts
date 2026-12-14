import { describe, expect, expectTypeOf, it } from "vitest";
import { bookPageMatch } from "./book-page";
import {
	activeSidebarPosition,
	continuesHintHold,
	endsHintHold,
	placeSection,
	SIDEBAR_ROUTES,
	startsHintHold,
	stepSidebarPosition,
} from "./sidebar-navigation";

describe("SIDEBAR_ROUTES", () => {
	it("keeps each route's exact path type", () => {
		expectTypeOf(SIDEBAR_ROUTES.allBooks.path).toEqualTypeOf<"/">();
		expectTypeOf(SIDEBAR_ROUTES.authors.path).toEqualTypeOf<"/authors">();
	});
});

describe("activeSidebarPosition", () => {
	const SHELF_IDS = ["unread", "dragons"];
	const at = (
		pathname: string,
		routeId: string = pathname,
		params: Record<string, string> = {},
	) =>
		activeSidebarPosition({
			pathname,
			bookPage: bookPageMatch(routeId, params),
			shelfIds: SHELF_IDS,
		});

	it("finds the list page showing, a book being edited counting as All Books", () => {
		expect(at("/")).toBe(0);
		expect(at("/books/12", "/books/$bookId", { bookId: "12" })).toBe(0);
		expect(at("/authors", "/authors/")).toBe(1);
		expect(at("/tags", "/tags/")).toBe(3);
		expect(at("/settings")).toBe(-1);
	});

	it("lights a subject's list item on the subject's page", () => {
		expect(at("/authors/12", "/authors/$authorId", { authorId: "12" })).toBe(1);
		expect(at("/series/4", "/series/$seriesId", { seriesId: "4" })).toBe(2);
		expect(at("/tags/7", "/tags/$tagId", { tagId: "7" })).toBe(3);
		expect(
			at("/publishers/3", "/publishers/$publisherId", { publisherId: "3" }),
		).toBe(4);
	});

	it("still lights the list item when the subject's id is not one", () => {
		expect(at("/tags/abc", "/tags/$tagId", { tagId: "abc" })).toBe(3);
	});

	it("lights a shelf on its page, after the route items", () => {
		expect(
			at("/shelves/unread", "/shelves/$shelfId", { shelfId: "unread" }),
		).toBe(5);
		expect(
			at("/shelves/dragons", "/shelves/$shelfId", { shelfId: "dragons" }),
		).toBe(6);
	});

	it("lights nothing on the page of a shelf the sidebar doesn't list", () => {
		expect(at("/shelves/gone", "/shelves/$shelfId", { shelfId: "gone" })).toBe(
			-1,
		);
	});
});

describe("placeSection", () => {
	it("names the list a subject's page sits under, and links to it", () => {
		expect(placeSection({ kind: "author", id: "12" })).toEqual({
			label: "Authors",
			link: { to: "/authors" },
		});
		expect(placeSection({ kind: "series", id: 4 })).toEqual({
			label: "Series",
			link: { to: "/series" },
		});
		expect(placeSection({ kind: "tag", id: 7 })).toEqual({
			label: "Tags",
			link: { to: "/tags" },
		});
		expect(placeSection({ kind: "publisher", id: 3 })).toEqual({
			label: "Publishers",
			link: { to: "/publishers" },
		});
	});

	it("puts nothing above All Books or a shelf", () => {
		expect(placeSection({ kind: "allBooks" })).toBeNull();
		expect(placeSection({ kind: "shelf", id: "shelf-1" })).toBeNull();
	});
});

describe("stepSidebarPosition", () => {
	it("steps through the items, wraps at both ends, and starts at an end when nothing is showing", () => {
		expect(stepSidebarPosition(2, 7, 1)).toBe(3);
		expect(stepSidebarPosition(6, 7, 1)).toBe(0);
		expect(stepSidebarPosition(0, 7, -1)).toBe(6);
		expect(stepSidebarPosition(-1, 7, 1)).toBe(0);
		expect(stepSidebarPosition(-1, 7, -1)).toBe(6);
	});
});

describe("hint hold", () => {
	const press = (overrides: Partial<Parameters<typeof startsHintHold>[0]>) => ({
		key: "Control",
		repeat: false,
		ctrlKey: true,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		...overrides,
	});

	it("starts on the modifier alone, outside a field", () => {
		expect(startsHintHold(press({}), "Control")).toBe(true);
		expect(
			startsHintHold(
				press({ key: "Meta", ctrlKey: false, metaKey: true }),
				"Meta",
			),
		).toBe(true);
		expect(startsHintHold(press({}), "Meta")).toBe(false);
	});

	it("doesn't start with another modifier held, in a field, or on a repeat", () => {
		expect(startsHintHold(press({ shiftKey: true }), "Control")).toBe(false);
		expect(startsHintHold(press({ metaKey: true }), "Control")).toBe(false);
		expect(
			startsHintHold(
				press({ target: { tagName: "INPUT", type: "text" } }),
				"Control",
			),
		).toBe(false);
		expect(startsHintHold(press({ repeat: true }), "Control")).toBe(false);
		expect(continuesHintHold(press({ repeat: true }), "Control")).toBe(true);
	});

	it("goes on across the chords that walk the sidebar", () => {
		const held = (overrides: Parameters<typeof press>[0]) =>
			continuesHintHold(press(overrides), "Control");
		expect(held({ key: "PageDown" })).toBe(true);
		expect(held({ key: "PageUp" })).toBe(true);
		expect(held({ key: "Tab" })).toBe(true);
		expect(held({ key: "Shift", shiftKey: true })).toBe(true);
		expect(held({ key: "Tab", shiftKey: true })).toBe(true);
		expect(held({ key: "&", code: "Digit1" })).toBe(true);
		expect(
			continuesHintHold(
				press({ key: "2", code: "Digit2", ctrlKey: false, metaKey: true }),
				"Meta",
			),
		).toBe(true);
	});

	it("ends on any other chord", () => {
		const held = (overrides: Parameters<typeof press>[0]) =>
			continuesHintHold(press(overrides), "Control");
		expect(held({ key: "c", code: "KeyC" })).toBe(false);
		expect(held({ key: "f", code: "KeyF" })).toBe(false);
		expect(held({ key: "PageDown", shiftKey: true })).toBe(false);
		expect(held({ key: "PageDown", altKey: true })).toBe(false);
		expect(held({ key: "PageDown", ctrlKey: false })).toBe(false);
		expect(held({ key: "0", code: "Digit0" })).toBe(false);
		expect(
			continuesHintHold(
				press({ key: "Tab", ctrlKey: false, metaKey: true }),
				"Meta",
			),
		).toBe(false);
	});

	it("ends on the modifier's release, not a walking key's", () => {
		const up = (key: string, ctrlKey: boolean) =>
			endsHintHold({ key, ctrlKey, metaKey: false, altKey: false }, "Control");
		expect(up("PageDown", true)).toBe(false);
		expect(up("Shift", true)).toBe(false);
		expect(up("Control", false)).toBe(true);
		expect(up("PageDown", false)).toBe(true);
	});
});
