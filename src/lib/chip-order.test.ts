import { describe, expect, it } from "vitest";
import {
	fixedChipKey,
	initialChipOrder,
	orderChipsNewestFirst,
	sameChipKeys,
} from "@/lib/chip-order";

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

describe("fixed chips", () => {
	const want = fixedChipKey("hardcover:status:1");
	const reading = fixedChipKey("hardcover:status:2");
	const favourites = fixedChipKey("hardcover:list:7");

	it("lead the bar in their given order from the start", () => {
		expect(initialChipOrder(["a", want, "b", reading])).toEqual([
			want,
			reading,
			"a",
			"b",
		]);
		expect(orderChipsNewestFirst(["x"], ["a", want])).toEqual({
			keys: [want, "a"],
			newest: null,
		});
	});

	it("ring when added but keep the draft's order", () => {
		expect(orderChipsNewestFirst([want, "a"], [want, reading, "a"])).toEqual({
			keys: [want, reading, "a"],
			newest: reading,
		});
		expect(
			orderChipsNewestFirst(
				[want, reading, "a"],
				[want, reading, favourites, "a"],
			),
		).toEqual({ keys: [want, reading, favourites, "a"], newest: favourites });
	});

	it("go back to their place when Revert restores one", () => {
		expect(orderChipsNewestFirst([reading, "a"], [want, reading, "a"])).toEqual(
			{ keys: [want, reading, "a"], newest: want },
		);
	});

	it("stay put while other chips move to the front", () => {
		expect(orderChipsNewestFirst([want, "a"], [want, "a", "b"])).toEqual({
			keys: [want, "b", "a"],
			newest: "b",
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
