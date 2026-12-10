import { describe, expect, it } from "vitest";
import { crossedProgress, unitClamp } from "./scroll-progress";

describe("unitClamp", () => {
	it("holds values between 0 and 1", () => {
		expect(unitClamp(-2)).toBe(0);
		expect(unitClamp(0.4)).toBe(0.4);
		expect(unitClamp(3)).toBe(1);
		expect(unitClamp(Number.NaN)).toBe(0);
	});
});

describe("crossedProgress", () => {
	it("is 0 while the box is below the edge", () => {
		expect(crossedProgress(50, { top: 80, height: 40 })).toBe(0);
		expect(crossedProgress(50, { top: 50, height: 40 })).toBe(0);
	});

	it("follows the box as it crosses the edge", () => {
		expect(crossedProgress(50, { top: 40, height: 40 })).toBe(0.25);
		expect(crossedProgress(50, { top: 30, height: 40 })).toBe(0.5);
	});

	it("is 1 once the box is above the edge", () => {
		expect(crossedProgress(50, { top: 10, height: 40 })).toBe(1);
		expect(crossedProgress(50, { top: -200, height: 40 })).toBe(1);
	});

	it("steps for a box with no height", () => {
		expect(crossedProgress(50, { top: 60, height: 0 })).toBe(0);
		expect(crossedProgress(50, { top: 40, height: 0 })).toBe(1);
	});
});
