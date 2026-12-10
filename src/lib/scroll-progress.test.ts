import { describe, expect, it } from "vitest";
import { crossedProgress, settledScroll, unitClamp } from "./scroll-progress";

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

describe("settledScroll", () => {
	it("leaves a title at rest at either end", () => {
		expect(settledScroll(0, 80)).toBeUndefined();
		expect(settledScroll(80, 80)).toBeUndefined();
		expect(settledScroll(400, 80)).toBeUndefined();
	});

	it("opens a title folded less than halfway", () => {
		expect(settledScroll(30, 80)).toBe(0);
	});

	it("folds a title folded halfway or more", () => {
		expect(settledScroll(40, 80)).toBe(80);
		expect(settledScroll(70, 80)).toBe(80);
	});

	it("treats a fraction short of either end as at rest", () => {
		expect(settledScroll(0.5, 80)).toBeUndefined();
		expect(settledScroll(79.4, 80)).toBeUndefined();
	});

	it("does nothing without a title to fold", () => {
		expect(settledScroll(10, 0)).toBeUndefined();
	});
});
