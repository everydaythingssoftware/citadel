import { describe, expect, it } from "vitest";
import { placeMenu } from "./context-menu";
import { clickOpensMenu, keyOpensMenu, menuAnchorBelow } from "./menu-button";

const key = (
	name: string,
	modifiers: Partial<Parameters<typeof keyOpensMenu>[0]> = {},
) => ({
	key: name,
	altKey: false,
	ctrlKey: false,
	metaKey: false,
	shiftKey: false,
	...modifiers,
});

describe("menuAnchorBelow", () => {
	it("opens the menu under the button, from its leading edge", () => {
		expect(menuAnchorBelow({ left: 240, bottom: 60 })).toEqual({
			x: 240,
			y: 64,
		});
	});

	it("leaves the menu on screen in a narrow window", () => {
		// "Edited" near the right edge of a 430px panel in a 640px window.
		const anchor = menuAnchorBelow({ left: 560, bottom: 60 });
		const placed = placeMenu({
			...anchor,
			width: 190,
			height: 110,
			viewportWidth: 640,
			viewportHeight: 800,
		});
		expect(placed.left).toBeGreaterThanOrEqual(8);
		expect(placed.left + 190).toBeLessThanOrEqual(640 - 8);
		expect(placed.top).toBe(64);
	});

	it("slides the menu up when the button is at the window's foot", () => {
		const placed = placeMenu({
			...menuAnchorBelow({ left: 20, bottom: 780 }),
			width: 190,
			height: 110,
			viewportWidth: 640,
			viewportHeight: 800,
		});
		expect(placed.top + 110).toBeLessThanOrEqual(800 - 8);
	});
});

describe("keyOpensMenu", () => {
	it("opens on Down Arrow", () => {
		expect(keyOpensMenu(key("ArrowDown"))).toBe(true);
	});

	it("leaves Return and Space to the button's own click", () => {
		expect(keyOpensMenu(key("Enter"))).toBe(false);
		expect(keyOpensMenu(key(" "))).toBe(false);
	});

	it("leaves other keys and chords alone", () => {
		expect(keyOpensMenu(key("ArrowUp"))).toBe(false);
		expect(keyOpensMenu(key("Tab"))).toBe(false);
		expect(keyOpensMenu(key("ArrowDown", { metaKey: true }))).toBe(false);
		expect(keyOpensMenu(key("ArrowDown", { altKey: true }))).toBe(false);
		expect(keyOpensMenu(key("ArrowDown", { ctrlKey: true }))).toBe(false);
		expect(keyOpensMenu(key("ArrowDown", { shiftKey: true }))).toBe(false);
	});
});

describe("clickOpensMenu", () => {
	it("opens a closed menu", () => {
		expect(clickOpensMenu(false)).toBe(true);
	});

	it("leaves closed the menu its own press just closed", () => {
		expect(clickOpensMenu(true)).toBe(false);
	});
});
