import { describe, expect, it } from "vitest";
import {
	parseSearchParams,
	stringifySearchParams,
} from "@/lib/navigation/search-params";

describe("clean URL search params", () => {
	it("serializes flat filter arrays as comma-separated values without JSON brackets", () => {
		const query = stringifySearchParams({
			series: [13, 12, 2, 9, 5, 10],
			tags: [6, 1],
			publishers: [66, 96, 12],
			anyOf: ["series", "tags", "publishers"],
		});
		expect(query).toBe(
			"?series=13,12,2,9,5,10&tags=6,1&publishers=66,96,12&anyOf=series,tags,publishers",
		);
	});

	it("round-trips numeric lists, string lists, and filter group rules", () => {
		const original = {
			authors: ["a1", "a2"],
			series: [13, 12],
			notTags: [4],
			anyOf: ["series"],
			empty: ["publishers"],
			scope: "authors",
		};
		const serialized = stringifySearchParams(original);
		expect(parseSearchParams(serialized)).toEqual(original);
	});

	it("round-trips structured filter group rules", () => {
		const rules = {
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [
						{ kind: "condition", field: "tags", verb: "is", values: [6] },
					],
				},
			],
		};
		const serialized = stringifySearchParams({ rules });
		expect(parseSearchParams(serialized)).toEqual({ rules });
	});

	it("omits empty arrays, null, and undefined values", () => {
		expect(
			stringifySearchParams({
				series: [],
				tags: undefined,
				publishers: null,
				scope: "",
			}),
		).toBe("");
	});

	it("ignores malformed rules JSON and non-integer numeric ids", () => {
		expect(parseSearchParams("?series=12,nope,5&rules=%7Bbad")).toEqual({
			series: [12, 5],
		});
	});
});
