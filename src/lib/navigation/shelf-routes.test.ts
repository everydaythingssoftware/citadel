import { describe, expect, it } from "vitest";
import { stringifySearchParams } from "@/lib/navigation/search-params";
import { none, some } from "@/lib/option";
import { EMPTY_LAYER, layerRoute, layerWithRoute } from "@/lib/shelf-layer";
import type { BookRouteFilters } from "@/lib/shelves";
import {
	isShelfPath,
	shelfIdAtPath,
	shelfNavigation,
	shelfPath,
	shelfRouteState,
	shelfViewSearch,
} from "./shelf-routes";

const searchString = (search: BookRouteFilters): string =>
	stringifySearchParams({ ...search });

describe("shelf paths", () => {
	it("addresses a shelf by id in the path", () => {
		expect(shelfPath("shelf-1")).toBe("/shelves/shelf-1");
		expect(shelfPath("a/b c")).toBe("/shelves/a%2Fb%20c");
	});

	it("reads the shelf id back from its path", () => {
		expect(shelfIdAtPath("/shelves/shelf-1")).toEqual(some("shelf-1"));
		expect(shelfIdAtPath("/shelves/a%2Fb%20c")).toEqual(some("a/b c"));
		expect(shelfIdAtPath("/shelves/shelf-1/")).toEqual(some("shelf-1"));
		expect(isShelfPath("/shelves/shelf-1")).toBe(true);
	});

	it("is no shelf on other paths or malformed ids", () => {
		for (const path of [
			"/",
			"/shelves",
			"/shelves/",
			"/shelves/a/b",
			"/tags/3",
			"/shelves/%E0%A4%A",
		])
			expect(shelfIdAtPath(path)).toEqual(none());
		expect(isShelfPath("/tags/3")).toBe(false);
	});
});

describe("clean shelf URLs", () => {
	it("has no query string without View filters", () => {
		expect(shelfViewSearch({})).toEqual({});
		expect(shelfViewSearch({ tags: [] })).toEqual({});
		const options = shelfNavigation("kindle");
		expect(options).toEqual({
			to: "/shelves/$shelfId",
			params: { shelfId: "kindle" },
			search: {},
		});
		expect(searchString(options.search)).toBe("");
	});

	it("puts View route filters in the query string, cleanly separated from Shelf rules", () => {
		const options = shelfNavigation("kindle", { tags: [168] });
		expect(options).toEqual({
			to: "/shelves/$shelfId",
			params: { shelfId: "kindle" },
			search: { tags: [168] },
		});
		expect(searchString(options.search)).toBe("?tags=168");
	});

	it("serializes flat View filters and groups without shelf rules", () => {
		expect(
			searchString(
				shelfNavigation("kindle", {
					tags: [168, 3],
					anyOf: ["tags"],
				}).search,
			),
		).toBe("?tags=168,3&anyOf=tags");
	});

	it("round-trips View filters through the layer's route search", () => {
		const layer = layerWithRoute(EMPTY_LAYER, { tags: [168] });
		expect(layer.filters.route).toEqual({ tags: [168] });
		expect(layerRoute(layer)).toEqual({ tags: [168] });
		const rules = {
			match: "any" as const,
			items: [
				{
					kind: "condition" as const,
					field: "tags" as const,
					verb: "anyOf" as const,
					values: [168, 3],
				},
			],
		};
		const grouped = layerWithRoute(EMPTY_LAYER, { rules });
		expect(layerRoute(grouped)).toEqual({ rules });
		expect(layerWithRoute(EMPTY_LAYER, {}).rules).toBeUndefined();
		expect(layerRoute(EMPTY_LAYER)).toEqual({});
	});
});

describe("shelf route loading gate", () => {
	it("waits for shelves before deciding a link is missing", () => {
		expect(shelfRouteState("s1", false, [])).toBe("waiting");
		expect(shelfRouteState("s1", false, ["s1"])).toBe("waiting");
	});

	it("finds or reports a shelf once loaded, and leaves non-shelf routes alone", () => {
		expect(shelfRouteState(undefined, false, [])).toBe("all");
		expect(shelfRouteState("s1", true, ["s1"])).toBe("found");
		expect(shelfRouteState("s1", true, ["s2"])).toBe("missing");
	});
});
