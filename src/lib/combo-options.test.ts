import { describe, expect, it } from "vitest";
import { comboMatches } from "./combo-options";

const OPTIONS = [
	{ value: "keep", label: "Keep each book’s language", pinned: true },
	{ value: "eng", label: "English" },
	{ value: "fra", label: "French" },
	{ value: "deu", label: "German" },
	{ value: "ang", label: "Old English" },
];

describe("comboMatches", () => {
	it("offers everything, in order, before anything is typed", () => {
		expect(comboMatches(OPTIONS, " ").map((o) => o.value)).toEqual([
			"keep",
			"eng",
			"fra",
			"deu",
			"ang",
		]);
	});

	it("keeps pinned options and ranks starts before words inside", () => {
		expect(comboMatches(OPTIONS, "eng").map((o) => o.value)).toEqual([
			"keep",
			"eng",
			"ang",
		]);
	});

	it("leaves out what doesn't match", () => {
		expect(comboMatches(OPTIONS, "xyz").map((o) => o.value)).toEqual(["keep"]);
	});
});
