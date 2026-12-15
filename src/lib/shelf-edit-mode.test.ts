import { describe, expect, it } from "vitest";
import { canLeaveEditing, shelfChrome, shelfEditing } from "./shelf-edit-mode";

describe("shelf edit mode", () => {
	it("is off on a shelf until chosen", () => {
		expect(
			shelfEditing({ shelfId: "a", editingShelfId: null, edited: false }),
		).toBe(false);
		expect(
			shelfEditing({ shelfId: "a", editingShelfId: "a", edited: false }),
		).toBe(true);
	});

	it("follows the shelf: editing one shelf isn't editing the next", () => {
		expect(
			shelfEditing({ shelfId: "b", editingShelfId: "a", edited: false }),
		).toBe(false);
		expect(
			shelfEditing({ shelfId: null, editingShelfId: "a", edited: false }),
		).toBe(false);
	});

	it("stays on while the shelf has changes, so a draft never hides", () => {
		expect(
			shelfEditing({ shelfId: "a", editingShelfId: null, edited: true }),
		).toBe(true);
		expect(canLeaveEditing(true, true)).toBe(false);
		expect(canLeaveEditing(true, false)).toBe(true);
		expect(canLeaveEditing(false, false)).toBe(false);
	});

	it("lays filters over a shelf until it is edited; other pages filter themselves", () => {
		expect(shelfChrome(true, false)).toEqual({
			layered: true,
			shelfActions: false,
			members: false,
		});
		expect(shelfChrome(true, true)).toEqual({
			layered: false,
			shelfActions: true,
			members: true,
		});
		expect(shelfChrome(false, false)).toEqual({
			layered: false,
			shelfActions: false,
			members: false,
		});
	});
});
