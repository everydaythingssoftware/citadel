import { describe, expect, it } from "vitest";
import {
	type FilterMenuRow,
	filterMenuActionRows,
	startsActions,
} from "./filter-menu";

const labels = (rows: FilterMenuRow[]) => rows.map((row) => row.label);

describe("filterMenuActionRows", () => {
	it("lists every action when nothing is typed", () => {
		expect(labels(filterMenuActionRows("", "Add source…"))).toEqual([
			"Add filter group",
			"Add source…",
		]);
		expect(labels(filterMenuActionRows("  "))).toEqual(["Add filter group"]);
	});

	it.each([
		"hard",
		"hardcover",
		"source",
		"Source",
		"link",
		"add s",
		"feed",
	])("finds Add source… by %s", (query) => {
		expect(labels(filterMenuActionRows(query, "Add source…"))).toEqual([
			"Add source…",
		]);
	});

	it("finds Connect Hardcover… by its own name too", () => {
		expect(
			labels(filterMenuActionRows("connect", "Connect Hardcover…")),
		).toEqual(["Connect Hardcover…"]);
		expect(labels(filterMenuActionRows("hard", "Connect Hardcover…"))).toEqual([
			"Connect Hardcover…",
		]);
	});

	it("finds Add filter group by its name", () => {
		expect(labels(filterMenuActionRows("group", "Add source…"))).toEqual([
			"Add filter group",
		]);
		expect(labels(filterMenuActionRows("add", "Add source…"))).toEqual([
			"Add filter group",
			"Add source…",
		]);
	});

	it("leaves actions out when what is typed doesn't name them", () => {
		expect(filterMenuActionRows("fantasy", "Add source…")).toEqual([]);
		expect(filterMenuActionRows("…", "Add source…")).toEqual([]);
	});
});

describe("startsActions", () => {
	const field: FilterMenuRow = {
		key: "field:tags",
		kind: "field",
		field: "tags",
		fieldLabel: "Tag",
		label: "Tag",
		on: false,
	};
	const [group, source] = filterMenuActionRows("", "Add source…");

	it("sets the first action after filter rows apart", () => {
		if (group === undefined || source === undefined) throw new Error();
		expect(startsActions([field, group, source], 1)).toBe(true);
		expect(startsActions([field, group, source], 2)).toBe(false);
		expect(startsActions([field, source], 1)).toBe(true);
	});

	it("adds no divider when only actions match", () => {
		if (source === undefined) throw new Error();
		expect(startsActions([source], 0)).toBe(false);
	});
});
