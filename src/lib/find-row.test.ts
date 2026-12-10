import { describe, expect, it } from "vitest";
import { fitsOneRow } from "./find-row";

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
