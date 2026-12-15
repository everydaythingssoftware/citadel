import { describe, expect, it } from "vitest";
import { isMenuItem } from "@/lib/context-menu";
import {
	macSortMenu,
	sortButtonValue,
	sortChoiceOf,
	sortDescription,
	sortOrderOf,
	viewModeEntries,
} from "./sort-menu";

const labels = (entries: ReturnType<typeof macSortMenu>) =>
	entries.map((entry) =>
		entry.type === "separator"
			? "—"
			: `${entry.type === "header" ? "#" : ""}${entry.label}${"checked" in entry && entry.checked ? " ✓" : ""}`,
	);

describe("sort menu", () => {
	it("round-trips every order through its key and direction", () => {
		for (const order of [
			"nameAz",
			"nameZa",
			"authorAz",
			"authorZa",
			"addedNewest",
			"addedOldest",
		] as const)
			expect(sortOrderOf(sortChoiceOf(order))).toBe(order);
	});

	it("draws the Mac menu as headings with directions beneath, one check", () => {
		expect(labels(macSortMenu("addedNewest", "none", () => {}))).toEqual([
			"#Title",
			"A to Z",
			"Z to A",
			"—",
			"#Author",
			"A to Z",
			"Z to A",
			"—",
			"#Date Added",
			"Newest First ✓",
			"Oldest First",
		]);
	});

	it("offers only series order in a series", () => {
		expect(labels(macSortMenu("nameAz", "only", () => {}))).toEqual([
			"Series Order ✓",
		]);
		expect(sortButtonValue("nameAz", "only")).toBe("Series order");
	});

	it("offers series order first on an author's page", () => {
		const menu = labels(macSortMenu("nameAz", "on", () => {}));
		expect(menu.slice(0, 4)).toEqual([
			"Series Order ✓",
			"—",
			"#Title",
			"A to Z",
		]);
		expect(menu.filter((label) => label.endsWith("✓"))).toHaveLength(1);
	});

	it("names the order in words", () => {
		expect(sortButtonValue("addedOldest", "none")).toBe("Date added");
		expect(sortDescription("addedOldest")).toBe("date added, oldest first");
	});
});

describe("the phone's view modes", () => {
	it("offers Grid and List with the active view checked", () => {
		const menu = labels(viewModeEntries("list", () => {}));
		expect(menu).toEqual(["Grid", "List ✓"]);
		expect(labels(viewModeEntries("grid", () => {}))).toEqual([
			"Grid ✓",
			"List",
		]);
	});

	it("sets the chosen view", () => {
		const picked: string[] = [];
		const entries = viewModeEntries("grid", (view) => picked.push(view));
		const list = entries.find(
			(entry) => isMenuItem(entry) && entry.id === "view-list",
		);
		if (list !== undefined && isMenuItem(list)) list.onSelect();
		expect(picked).toEqual(["list"]);
	});
});
