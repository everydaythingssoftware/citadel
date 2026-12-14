import { describe, expect, it, vi } from "vitest";
import { isMenuItem, moveHighlight, tidyEntries } from "./context-menu";
import { shelfChangeEntries } from "./shelf-changes-menu";

const actions = () => ({
	update: vi.fn(),
	revert: vi.fn(),
	saveAsNew: vi.fn(),
});

describe("shelfChangeEntries", () => {
	it("offers Update Shelf, Revert and, apart, Save as New Shelf…", () => {
		const entries = shelfChangeEntries(actions());
		expect(
			entries.map((entry) => (isMenuItem(entry) ? entry.label : "-")),
		).toEqual(["Update Shelf", "Revert", "-", "Save as New Shelf…"]);
		expect(tidyEntries(entries)).toEqual(entries);
	});

	it("runs the action of the item chosen, and only that one", () => {
		const chosen = actions();
		const entries = shelfChangeEntries(chosen).filter(isMenuItem);
		entries[1]?.onSelect();
		expect(chosen.revert).toHaveBeenCalledOnce();
		expect(chosen.update).not.toHaveBeenCalled();
		expect(chosen.saveAsNew).not.toHaveBeenCalled();
		entries[0]?.onSelect();
		entries[2]?.onSelect();
		expect(chosen.update).toHaveBeenCalledOnce();
		expect(chosen.saveAsNew).toHaveBeenCalledOnce();
	});

	it("steps over the separator with the arrow keys, and wraps", () => {
		const entries = shelfChangeEntries(actions());
		const first = moveHighlight(entries, null, "first");
		const second = moveHighlight(entries, first, "next");
		const third = moveHighlight(entries, second, "next");
		expect([first, second, third]).toEqual([0, 1, 3]);
		expect(moveHighlight(entries, third, "next")).toBe(0);
		expect(moveHighlight(entries, first, "previous")).toBe(3);
	});
});
