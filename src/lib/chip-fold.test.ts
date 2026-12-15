import { describe, expect, it } from "vitest";
import { chipsVisible, moreLabel } from "@/lib/chip-fold";

describe("chipsVisible", () => {
	it("shows chips that fit in order and folds the rest", () => {
		expect(
			chipsVisible({
				widths: [100, 100, 100, 100],
				room: 300,
				more: 80,
			}),
		).toEqual([true, true, false, false]);
		expect(
			chipsVisible({ widths: [100, 100, 100], room: 300, more: 80 }),
		).toEqual([true, true, true]);
	});

	it("keeps pinned drop chips visible even when they would fold", () => {
		expect(
			chipsVisible({
				widths: [100, 100, 100, 100],
				room: 300,
				more: 80,
				pinned: [3],
			}),
		).toEqual([true, false, false, true]);
	});

	it("keeps the first chip visible when nothing fits", () => {
		expect(chipsVisible({ widths: [400, 100], room: 300, more: 80 })).toEqual([
			true,
			false,
		]);
	});

	it("keeps all pinned chips visible when every chip is a target", () => {
		expect(
			chipsVisible({
				widths: [200, 200],
				room: 100,
				more: 80,
				pinned: [0, 1],
			}),
		).toEqual([true, true]);
	});
});

describe("moreLabel", () => {
	it("counts the chips folded away", () => {
		expect(moreLabel(11)).toBe("11 more");
	});
});
