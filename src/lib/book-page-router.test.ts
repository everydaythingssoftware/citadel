import {
	type AnyRouter,
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	BOOK_PAGE_ROUTE_ID,
	type BookPageSearch,
	parseBookPageSearch,
	placeLink,
	showingPageOf,
	withQuery,
} from "./book-page";
import { listBehindCarried, listBehindOf } from "./list-return";

// What the book pages rely on the router for, checked against the real
// router: no DOM and no React, with the app's paths and search parsing.
// The router is told it runs in a window (`isServer: false`), of which it
// asks only for an origin here.
beforeEach(() => {
	vi.stubGlobal("window", {});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const makeRouter = (url: string) => {
	const root = createRootRoute();
	const routes = [
		...Object.values(BOOK_PAGE_ROUTE_ID).map((path) =>
			createRoute({
				getParentRoute: () => root,
				path,
				validateSearch: parseBookPageSearch,
			}),
		),
		createRoute({ getParentRoute: () => root, path: "/authors/" }),
	];
	const router: AnyRouter = createRouter({
		routeTree: root.addChildren(routes),
		history: createMemoryHistory({ initialEntries: [url] }),
		// As in the window: without this the router, finding no document,
		// takes the paths it has for rendering on a server.
		isServer: false,
	});
	return router;
};

const BASE = { query: "", sortOrder: "authorAz", hideRead: false } as const;

/** Lets a navigation land: nothing mounts the router here to load it. */
const settle = async (router: AnyRouter) => {
	await router.load();
	return showingPageOf(router.state.matches.at(-1));
};

describe("a book page in the router", () => {
	it("is read from the innermost match, with its parsed search", async () => {
		const router = makeRouter("/authors/12?tags=%5B3%2C4%5D&q=dragon&page=2");
		expect(await settle(router)).toEqual({
			bookPage: { kind: "page", place: { kind: "author", id: "12" } },
			search: { tags: [3, 4], q: "dragon" },
		});
	});

	it("reads a bare author id in the search as a string", async () => {
		const router = makeRouter("/?authors=12");
		expect((await settle(router)).search).toEqual({ authors: ["12"] });
	});

	it("is not one on a list page, whose path has no trailing slash", async () => {
		const router = makeRouter("/authors");
		expect((await settle(router)).bookPage).toEqual({ kind: "none" });
		expect(router.state.location.pathname).toBe("/authors");
	});

	it("drops the search params of links from before subject pages", async () => {
		const router = makeRouter("/?author_id=12&tag_id=7");
		expect(await settle(router)).toEqual({
			bookPage: { kind: "page", place: { kind: "allBooks" } },
			search: {},
		});
	});

	it("keeps a shelf id as written", async () => {
		const id = "3f2b8c1e-9d4a-4f6b-8a7c-1e2d3c4b5a69";
		const router = makeRouter(`/shelves/${id}`);
		expect((await settle(router)).bookPage).toEqual({
			kind: "page",
			place: { kind: "shelf", id },
		});
		expect(router.state.location.pathname).toBe(`/shelves/${id}`);
	});

	it("goes to a subject's page with none of the current page's search", async () => {
		const router = makeRouter("/?q=dragon&tags=%5B3%5D");
		await settle(router);
		void router.navigate(placeLink({ kind: "tag", id: 7 }));
		expect(await settle(router)).toEqual({
			bookPage: { kind: "page", place: { kind: "tag", id: 7 } },
			search: {},
		});
		expect(router.state.location.href).toBe("/tags/7");
	});
});

describe("the search text in the URL", () => {
	it.each([
		"dragon",
		"two words",
		" padded ",
		"123",
		"true",
		"null",
		'"quoted"',
		"[3]",
		"a&b=c",
		"é",
	])("comes back as typed: %j", async (text) => {
		const router = makeRouter("/tags/7");
		await settle(router);
		void router.navigate({
			...placeLink({ kind: "tag", id: 7 }),
			search: withQuery({}, text, BASE),
			replace: true,
		});
		expect((await settle(router)).search).toEqual({ q: text });
	});

	it("keeps an empty text apart from no text, as a shelf's page needs", async () => {
		const router = makeRouter("/shelves/dragons");
		await settle(router);
		const saved = { ...BASE, query: "dragon" };
		void router.navigate({
			...placeLink({ kind: "shelf", id: "dragons" }),
			search: withQuery({}, "", saved),
			replace: true,
		});
		expect((await settle(router)).search).toEqual({ q: "" });
	});
});

describe("history, as the search field listens to it", () => {
	const listen = (router: AnyRouter) => {
		const seen: string[] = [];
		router.history.subscribe(({ action }: { action: { type: string } }) =>
			seen.push(action.type),
		);
		return seen;
	};

	const write = (router: AnyRouter, search: BookPageSearch, replace: boolean) =>
		void router.navigate({ to: "/", search, replace });

	it("hears a navigation before navigate returns", async () => {
		const router = makeRouter("/");
		await settle(router);
		const seen = listen(router);
		// The page marks its own navigations by a flag it holds only for
		// the length of the call.
		write(router, { q: "dragon" }, true);
		expect(seen).toEqual(["REPLACE"]);
		write(router, { q: "dragon", tags: [3] }, false);
		expect(seen).toEqual(["REPLACE", "PUSH"]);
	});

	it("replaces the entry while typing, and pushes one for a filter", async () => {
		const router = makeRouter("/");
		await settle(router);
		write(router, { q: "d" }, true);
		await settle(router);
		write(router, { q: "dr" }, true);
		await settle(router);
		expect(router.history.length).toBe(1);
		write(router, { q: "dr", tags: [3] }, false);
		await settle(router);
		expect(router.history.length).toBe(2);
	});

	it("hears Back", async () => {
		const router = makeRouter("/");
		await settle(router);
		write(router, { tags: [3] }, false);
		await settle(router);
		const seen = listen(router);
		router.history.back();
		expect(seen).toEqual(["BACK"]);
		expect((await settle(router)).search).toEqual({});
	});

	it("hears nothing when a link leads to the URL already showing", async () => {
		const router = makeRouter("/");
		await settle(router);
		const seen = listen(router);
		void router.navigate({ to: "/" });
		await settle(router);
		expect(seen).toEqual([]);
	});

	it("gives every entry a key of its own, a replaced one included", async () => {
		const router = makeRouter("/");
		await settle(router);
		const first = router.state.location.state.__TSR_key;
		write(router, { q: "d" }, true);
		await settle(router);
		expect(router.state.location.state.__TSR_key).not.toBe(first);
	});
});

describe("the way back from a list row", () => {
	const AUTHOR = {
		to: BOOK_PAGE_ROUTE_ID.author,
		params: { authorId: "73" },
	} as const;

	const listBehind = (router: AnyRouter) =>
		listBehindOf(router.state.location.state);

	/** A page's own navigation: it carries what its entry says. */
	const carry = (router: AnyRouter, replaces: boolean) =>
		listBehindCarried(listBehind(router), replaces);

	/** A list row: its page starts one entry from the list. */
	const openRow = async (router: AnyRouter, listBehindNumber = 1) => {
		void router.navigate({
			...AUTHOR,
			state: { listBehind: listBehindNumber },
		});
		await settle(router);
	};

	it("keeps the number through a replace and adds one for a new entry", async () => {
		const router = makeRouter("/authors/");
		await settle(router);
		await openRow(router);
		expect(router.history.length).toBe(2);
		expect(listBehind(router)).toBe(1);

		// Typing replaces the entry it was typed on.
		void router.navigate({
			...AUTHOR,
			search: { q: "d" },
			replace: true,
			state: { listBehind: carry(router, true) },
		});
		await settle(router);
		expect(router.history.length).toBe(2);
		expect(listBehind(router)).toBe(1);

		// Removing a filter adds an entry; the list is one further back.
		void router.navigate({
			...AUTHOR,
			search: { q: "d", tags: [3] },
			state: { listBehind: carry(router, false) },
		});
		await settle(router);
		expect(router.history.length).toBe(3);
		expect(listBehind(router)).toBe(2);
	});

	it("goes back that many entries to the list, past pushes and replaces", async () => {
		const router = makeRouter("/authors/");
		await settle(router);
		await openRow(router);
		void router.navigate({
			...AUTHOR,
			search: { q: "d" },
			replace: true,
			state: { listBehind: carry(router, true) },
		});
		await settle(router);
		void router.navigate({
			...AUTHOR,
			search: { q: "d", tags: [3] },
			state: { listBehind: carry(router, false) },
		});
		await settle(router);

		const behind = listBehind(router);
		expect(behind).toBe(2);
		router.history.go(-(behind ?? 1));
		await settle(router);
		expect(router.state.location.pathname).toBe("/authors/");
		expect(listBehind(router)).toBeUndefined();

		// Forward is each entry as it was, its own number kept: the replaced
		// one first, then the one a filter added.
		router.history.forward();
		await settle(router);
		expect(router.state.location.pathname).toBe("/authors/73");
		expect(listBehind(router)).toBe(1);
		router.history.forward();
		await settle(router);
		expect(listBehind(router)).toBe(2);
	});

	it("has no number on an entry reached another way", async () => {
		const router = makeRouter("/authors/");
		await settle(router);
		void router.navigate(AUTHOR);
		await settle(router);
		expect(listBehind(router)).toBeUndefined();
	});

	it("drops the number on a navigation that doesn't carry it", async () => {
		const router = makeRouter("/authors/");
		await settle(router);
		await openRow(router);
		// A link, the sidebar or a typed URL starts an entry with no state.
		void router.navigate({ ...AUTHOR, search: { q: "d" } });
		await settle(router);
		expect(listBehind(router)).toBeUndefined();
	});

	it("lands on the list with go(-1) as Back does", async () => {
		const router = makeRouter("/authors/");
		await settle(router);
		await openRow(router);
		router.history.go(-1);
		await settle(router);
		expect(router.state.location.pathname).toBe("/authors/");
		expect(listBehind(router)).toBeUndefined();
	});
});
