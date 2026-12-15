import { describe, expect, it } from "vitest";
import { dragImageWidth, nativeDragPoint } from "./native-drag";

describe("nativeDragPoint", () => {
	it("takes macOS's and Linux's positions as CSS pixels already", () => {
		expect(nativeDragPoint({ x: 300, y: 120 }, "macos", 2)).toEqual({
			x: 300,
			y: 120,
		});
		expect(nativeDragPoint({ x: 300, y: 120 }, "linux", 2)).toEqual({
			x: 300,
			y: 120,
		});
	});

	it("turns Windows' device pixels into CSS pixels", () => {
		expect(nativeDragPoint({ x: 300, y: 120 }, "windows", 1.5)).toEqual({
			x: 200,
			y: 80,
		});
		expect(nativeDragPoint({ x: 300, y: 120 }, "windows", 0)).toEqual({
			x: 300,
			y: 120,
		});
	});
});

describe("dragImageWidth", () => {
	it("draws a dragged cover at half its size in the grid", () => {
		expect(dragImageWidth(134)).toBe(67);
		expect(dragImageWidth(10)).toBe(24);
	});
});
