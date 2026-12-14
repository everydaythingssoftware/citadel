import { describe, expect, it } from "vitest";
import { arrivalScrollOffset, mountScrollOffset } from "./index";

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

describe("mountScrollOffset", () => {
	it("returns to the recorded offset as the region mounts", () => {
		expect(mountScrollOffset(1500)).toBe(1500);
		expect(mountScrollOffset(0)).toBe(0);
	});

	it("starts a region with no record at the top, another page's offset or not", () => {
		expect(mountScrollOffset(undefined)).toBe(0);
	});
});
