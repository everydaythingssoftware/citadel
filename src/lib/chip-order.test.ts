import { describe, expect, it } from "vitest";
import { orderChipsNewestFirst, sameChipKeys } from "@/lib/chip-order";

describe("orderChipsNewestFirst", () => {
	it("keeps the given order for a whole new set and rings nothing", () => {
		expect(orderChipsNewestFirst(["x"], ["a", "b", "c"])).toEqual({
			keys: ["a", "b", "c"],
			newest: null,
		});
	});

	it("rings the first chip added after an empty bar", () => {
		expect(orderChipsNewestFirst([], ["a"])).toEqual({
			keys: ["a"],
			newest: "a",
		});
		expect(orderChipsNewestFirst([], [])).toEqual({ keys: [], newest: null });
	});

	it("moves a newly added chip to the front", () => {
		const result = orderChipsNewestFirst(["a", "b", "c"], ["a", "b", "c", "d"]);
		expect(result).toEqual({ keys: ["d", "a", "b", "c"], newest: "d" });
	});

	it("keeps surviving chips in their previous order", () => {
		const result = orderChipsNewestFirst(["b", "c", "a"], ["a", "b", "c", "d"]);
		expect(result).toEqual({ keys: ["d", "b", "c", "a"], newest: "d" });
	});

	it("rings nothing when a chip only changes or leaves", () => {
		expect(
			orderChipsNewestFirst(["a", "b", "c"], ["a", "b"]).newest,
		).toBeNull();
		expect(orderChipsNewestFirst(["a", "b"], ["a", "b"]).newest).toBeNull();
	});

	it("treats a completely replaced set as a fresh start", () => {
		expect(orderChipsNewestFirst(["x"], ["a", "b"])).toEqual({
			keys: ["a", "b"],
			newest: null,
		});
		expect(orderChipsNewestFirst(["x"], [])).toEqual({
			keys: [],
			newest: null,
		});
	});
});

describe("sameChipKeys", () => {
	it("compares keys in order", () => {
		expect(sameChipKeys(["a", "b"], ["a", "b"])).toBe(true);
		expect(sameChipKeys(["a", "b"], ["b", "a"])).toBe(false);
		expect(sameChipKeys(["a"], ["a", "b"])).toBe(false);
	});
});
