import { describe, expect, it, vi } from "vitest";
import {
	macSortMenu,
	sortButtonValue,
	sortChoiceOf,
	sortDescription,
	sortOrderOf,
	windowsSortMenu,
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

	it("draws the Windows menu as Explorer's: keys, then directions", () => {
		expect(labels(windowsSortMenu("nameZa", "none", () => {}))).toEqual([
			"Title ✓",
			"Author",
			"Date Added",
			"—",
			"Ascending",
			"Descending ✓",
		]);
	});

	it("keeps the direction when Windows changes the key", () => {
		const onSelect = vi.fn();
		const author = windowsSortMenu("nameZa", "none", onSelect).find(
			(entry) => entry.type !== "separator" && entry.id === "author",
		);
		if (author?.type === undefined || author.type === "item")
			author?.onSelect();
		expect(onSelect).toHaveBeenCalledWith("authorZa");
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
		expect(
			labels(windowsSortMenu("nameAz", "off", () => {})).slice(0, 3),
		).toEqual(["Series Order", "—", "Title ✓"]);
	});

	it("names the order in words", () => {
		expect(sortButtonValue("addedOldest", "none")).toBe("Date added");
		expect(sortDescription("addedOldest")).toBe("date added, oldest first");
	});
});
