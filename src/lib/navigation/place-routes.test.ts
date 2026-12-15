import { describe, expect, it } from "vitest";
import { none, some } from "@/lib/option";
import { type BookRouteFilters, routePlace } from "@/lib/shelves";
import { placeNavigation, routeNavigation } from "./place-navigation";
import {
	addressOf,
	isBooksPath,
	legacyPlaceRoute,
	placeAtPath,
	placeFromParam,
	placePath,
	routeAtLocation,
	routeWithPlace,
} from "./place-routes";

describe("place paths", () => {
	it("gives each place its own page by database id", () => {
		expect(placePath({ kind: "author", id: "12" })).toBe("/authors/12");
		expect(placePath({ kind: "series", id: 7 })).toBe("/series/7");
		expect(placePath({ kind: "tag", id: 3 })).toBe("/tags/3");
		expect(placePath({ kind: "publisher", id: 9 })).toBe("/publishers/9");
	});

	it("reads a place back from its path", () => {
		for (const place of [
			{ kind: "author", id: "a 1/b" },
			{ kind: "series", id: 7 },
			{ kind: "tag", id: 3 },
			{ kind: "publisher", id: 9 },
		] as const)
			expect(placeAtPath(placePath(place))).toEqual(some(place));
	});

	it("is no place on a list, All Books, a book or a bad id", () => {
		for (const path of [
			"/",
			"/authors",
			"/series/",
			"/books/4",
			"/series/seven",
			"/tags/-1",
			"/tags/1.5",
			"/authors/1/2",
		])
			expect(placeAtPath(path)).toEqual(none());
		expect(placeFromParam("series", "")).toEqual(none());
		expect(placeFromParam("authors", "")).toEqual(none());
	});

	it("counts All Books, a place's page and a shelf's page as books pages", () => {
		expect(isBooksPath("/")).toBe(true);
		expect(isBooksPath("/authors/12")).toBe(true);
		expect(isBooksPath("/shelves/kindle")).toBe(true);
		expect(isBooksPath("/authors")).toBe(false);
		expect(isBooksPath("/shelves")).toBe(false);
		expect(isBooksPath("/settings")).toBe(false);
	});
});

describe("routes and addresses", () => {
	it("keeps an author filter on All Books a filter", () => {
		const route = routeAtLocation("/", { authors: ["12"], tags: [3] });
		expect(route).toEqual(some({ authors: ["12"], tags: [3] }));
		expect(route.isSome && routePlace(route.value)).toBeUndefined();
		expect(routeNavigation({ authors: ["12"], tags: [3] })).toEqual({
			to: "/",
			search: { authors: ["12"], tags: [3] },
		});
	});

	it("makes the path's place the page's place, ahead of its filters", () => {
		const route = routeAtLocation("/authors/12", { authors: ["5"], tags: [3] });
		expect(route).toEqual(
			some({ authors: ["12", "5"], tags: [3], scope: "authors" }),
		);
		expect(route.isSome && routePlace(route.value)).toEqual({
			kind: "author",
			id: "12",
		});
	});

	it("ignores a scope in the search params", () => {
		expect(routeAtLocation("/", { tags: [3], scope: "tags" })).toEqual(
			some({ tags: [3] }),
		);
		expect(routeAtLocation("/series/7", { tags: [3], scope: "tags" })).toEqual(
			some({ series: [7], tags: [3], scope: "series" }),
		);
	});

	it("reads a shelf page's search params as View filters, with no place", () => {
		expect(routeAtLocation("/shelves/kindle", { tags: [168] })).toEqual(
			some({ tags: [168] }),
		);
		expect(routeAtLocation("/shelves/kindle", {})).toEqual(some({}));
	});

	it("is no books route off the books pages", () => {
		expect(routeAtLocation("/authors", {})).toEqual(none());
		expect(routeAtLocation("/books/4", {})).toEqual(none());
	});

	it("puts the place in the path and the rest in the search", () => {
		const route = routeWithPlace(
			{ kind: "series", id: 7 },
			{ series: [8], tags: [3] },
		);
		expect(addressOf(route)).toEqual({
			place: some({ kind: "series", id: 7 }),
			search: { series: [8], tags: [3] },
		});
		expect(routeNavigation(route)).toEqual({
			to: "/series/$seriesId",
			params: { seriesId: "7" },
			search: { series: [8], tags: [3] },
		});
	});

	it("round-trips every place through its address", () => {
		const routes: BookRouteFilters[] = [
			{ authors: ["12", "5"], tags: [3], scope: "authors" },
			// A place's own kind never combines by any: that would leave it.
			{ tags: [3, 4], anyOf: ["series"], series: [1, 2], scope: "tags" },
			{ publishers: [9], notTags: [2], scope: "publishers" },
			{ series: [7], empty: ["tags"], scope: "series" },
		];
		for (const route of routes) {
			const address = addressOf(route);
			expect(address.place.isSome).toBe(true);
			if (!address.place.isSome) continue;
			expect(
				routeAtLocation(placePath(address.place.value), address.search),
			).toEqual(some(route));
		}
	});

	it("opens a place's page with the router's params", () => {
		expect(placeNavigation({ kind: "author", id: "12" })).toEqual({
			to: "/authors/$authorId",
			params: { authorId: "12" },
			search: {},
		});
		expect(
			placeNavigation({ kind: "publisher", id: 9 }, { tags: [1] }),
		).toEqual({
			to: "/publishers/$publisherId",
			params: { publisherId: "9" },
			search: { tags: [1] },
		});
	});
});

describe("older addresses", () => {
	it("moves a tag's or publisher's scoped page to its own path", () => {
		expect(addressOf(legacyPlaceRoute({ tags: [3], scope: "tags" }))).toEqual({
			place: some({ kind: "tag", id: 3 }),
			search: {},
		});
		expect(
			addressOf(
				legacyPlaceRoute({ publishers: [9], tags: [1], scope: "publishers" }),
			),
		).toEqual({
			place: some({ kind: "publisher", id: 9 }),
			search: { tags: [1] },
		});
	});

	it("moves an author_id or series_id link to that place's page", () => {
		expect(
			addressOf(legacyPlaceRoute({ author_id: "a1", tag_id: "3" })),
		).toEqual({
			place: some({ kind: "author", id: "a1" }),
			search: { tags: [3] },
		});
		expect(addressOf(legacyPlaceRoute({ author_id: 12 }))).toEqual({
			place: some({ kind: "author", id: "12" }),
			search: {},
		});
		expect(addressOf(legacyPlaceRoute({ series_id: "7" }))).toEqual({
			place: some({ kind: "series", id: 7 }),
			search: {},
		});
	});

	it("leaves lists on All Books, as filters", () => {
		expect(addressOf(legacyPlaceRoute({ authors: ["a1"] }))).toEqual({
			place: none(),
			search: { authors: ["a1"] },
		});
	});
});
