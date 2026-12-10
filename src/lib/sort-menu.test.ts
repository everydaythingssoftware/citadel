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
		expect(labels(macSortMenu("addedNewest", false, () => {}))).toEqual([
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
		expect(labels(windowsSortMenu("nameZa", false, () => {}))).toEqual([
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
		const author = windowsSortMenu("nameZa", false, onSelect).find(
			(entry) => entry.type !== "separator" && entry.id === "author",
		);
		if (author?.type === undefined || author.type === "item")
			author?.onSelect();
		expect(onSelect).toHaveBeenCalledWith("authorZa");
	});

	it("offers only series order in a series", () => {
		expect(labels(macSortMenu("nameAz", true, () => {}))).toEqual([
			"Series Order ✓",
		]);
		expect(sortButtonValue("nameAz", true)).toBe("Series order");
	});

	it("names the order in words", () => {
		expect(sortButtonValue("addedOldest", false)).toBe("Date added");
		expect(sortDescription("addedOldest")).toBe("date added, oldest first");
	});
});
