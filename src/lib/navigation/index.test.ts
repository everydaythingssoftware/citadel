import { describe, expect, it } from "vitest";
import { arrivalScrollOffset } from "./index";

describe("arrivalScrollOffset", () => {
	it("returns to the offset recorded for the entry", () => {
		expect(arrivalScrollOffset(480, false)).toBe(480);
		expect(arrivalScrollOffset(480, true)).toBe(480);
		expect(arrivalScrollOffset(0, true)).toBe(0);
	});

	it("starts a new entry at the top once its content is in", () => {
		expect(arrivalScrollOffset(undefined, false)).toBe(0);
	});

	it("leaves the region alone when a new entry shows the view already there", () => {
		expect(arrivalScrollOffset(undefined, true)).toBeNull();
	});
});
