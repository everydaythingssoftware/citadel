import { describe, expect, expectTypeOf, it } from "vitest";
import { pageShortcuts } from "./app-shortcuts";
import {
	activeSidebarPosition,
	continuesHintHold,
	endsHintHold,
	SIDEBAR_ROUTE_PATHS,
	SIDEBAR_ROUTES,
	sidebarRouteLabel,
	sidebarItemDigit,
	startsHintHold,
	stepSidebarPosition,
} from "./sidebar-navigation";

describe("SIDEBAR_ROUTES", () => {
	it("lists the route items in the order the menu bar numbers them", () => {
		const goChords = pageShortcuts({ os: "windows", desktop: true }).flatMap(
			({ command, chord }) =>
				typeof command !== "string" && "go" in command
					? [[command.go, chord]]
					: [],
		);
		expect(goChords).toEqual(
			SIDEBAR_ROUTES.map(({ id }, position) => [
				id,
				`mod+${sidebarItemDigit(position)}`,
			]),
		);
	});

	it("gives each route item its own path and name", () => {
		expect(SIDEBAR_ROUTE_PATHS).toEqual({
			allBooks: "/",
			authors: "/authors",
			series: "/series",
			tags: "/tags",
			publishers: "/publishers",
		});
		expectTypeOf(SIDEBAR_ROUTE_PATHS.allBooks).toEqualTypeOf<"/">();
		expectTypeOf(SIDEBAR_ROUTE_PATHS.authors).toEqualTypeOf<"/authors">();
		expect(sidebarRouteLabel("allBooks")).toBe("All Books");
		expect(sidebarRouteLabel("publishers")).toBe("Publishers");
	});
});

describe("activeSidebarPosition", () => {
	const at = (pathname: string, openShelfIndex: number | null = null) =>
		activeSidebarPosition({ pathname, openShelfIndex });

	it("finds the item showing, a book counting as All Books, an open shelf after the route items", () => {
		expect(at("/")).toBe(0);
		expect(at("/books/12")).toBe(0);
		expect(at("/tags")).toBe(3);
		expect(at("/settings")).toBe(-1);
		expect(at("/", 1)).toBe(6);
	});

	it("highlights nothing while a shelf is open but not showing", () => {
		expect(at("/books/12", 1)).toBe(-1);
		expect(at("/", -1)).toBe(-1);
		expect(at("/authors", 1)).toBe(1);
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
