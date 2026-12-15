import { describe, expect, it } from "vitest";
import { FIND_ROW_LAYOUT, findRowLayout, fitsOneRow } from "./find-row";

const row = { find: 230, filter: 80, chips: [90, 80], controls: 150 };

describe("fitsOneRow", () => {
	it("keeps one row while everything fits", () => {
		// 230 + 80 + (90 + 6 + 80) + 150, and three gaps of 8.
		expect(fitsOneRow(row, 660)).toBe(true);
		expect(fitsOneRow(row, 659)).toBe(false);
	});

	it("counts nothing for parts that are absent", () => {
		expect(fitsOneRow({ ...row, filter: 0, chips: [] }, 388)).toBe(true);
	});
});

describe("findRowLayout", () => {
	it("always puts chips on a row of their own, even when everything fits", () => {
		expect(findRowLayout(row, 1000)).toBe(FIND_ROW_LAYOUT.chipsBelow);
		expect(findRowLayout(row, 660)).toBe(FIND_ROW_LAYOUT.chipsBelow);
		expect(findRowLayout(row, 600)).toBe(FIND_ROW_LAYOUT.chipsBelow);
	});

	it("uses one row without chips while everything fits", () => {
		expect(findRowLayout({ ...row, chips: [] }, 660)).toBe(
			FIND_ROW_LAYOUT.oneRow,
		);
	});

	it("splits without chips when even that row is too wide", () => {
		// Find + Filter + controls need 230 + 80 + 150 + 2 * 8 = 476.
		expect(findRowLayout({ ...row, chips: [] }, 475)).toBe(
			FIND_ROW_LAYOUT.split,
		);
		expect(findRowLayout({ ...row, chips: [] }, 476)).toBe(
			FIND_ROW_LAYOUT.oneRow,
		);
	});
});
