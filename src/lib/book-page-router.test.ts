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
	parseBookPageSearch,
	placeLink,
	showingPageOf,
	withQuery,
} from "./book-page";
import {
	LIST_ROW_OPENED,
	listBehindCarried,
	listBehindOf,
} from "./list-return";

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
	return createRouter({
		routeTree: root.addChildren(routes),
		history: createMemoryHistory({ initialEntries: [url] }),
		isServer: false,
	});
};

const settle = async (router: AnyRouter) => {
	await router.load();
	return showingPageOf(router.state.matches.at(-1));
};

describe("book page router integration", () => {
	it("parses subject routes, bare author ids, and drops legacy search params", async () => {
		const author = makeRouter("/authors/12?tags=%5B3%2C4%5D&q=dragon&page=2");
		expect(await settle(author)).toEqual({
			bookPage: { kind: "page", place: { kind: "author", id: "12" } },
			search: { tags: [3, 4], q: "dragon" },
		});

		const bare = makeRouter("/?authors=12&author_id=99");
		expect((await settle(bare)).search).toEqual({ authors: ["12"] });

		const list = makeRouter("/authors");
		expect((await settle(list)).bookPage).toEqual({ kind: "none" });
	});

	it("clears previous page search when navigating to another subject", async () => {
		const router = makeRouter("/?q=dragon&tags=%5B3%5D");
		await settle(router);
		void router.navigate(placeLink({ kind: "tag", id: 7 }));
		expect(await settle(router)).toEqual({
			bookPage: { kind: "page", place: { kind: "tag", id: 7 } },
			search: {},
		});
		expect(router.state.location.href).toBe("/tags/7");
	});

	it("steps back the exact entries to the list after replace and push edits", async () => {
		const router = makeRouter("/authors");
		await settle(router);

		// Open author from list (pushes, listBehind = 1)
		void router.navigate({
			...placeLink({ kind: "author", id: "12" }),
			state: LIST_ROW_OPENED,
		});
		await settle(router);
		expect(listBehindOf(router.state.location.state)).toBe(1);

		// Typing replaces entry (listBehind stays 1)
		const base = { query: "", sortOrder: "authorAz", hideRead: false } as const;
		const replaceBehind = listBehindCarried(
			listBehindOf(router.state.location.state),
			true,
		);
		void router.navigate({
			...placeLink({ kind: "author", id: "12" }),
			search: withQuery({}, "dune", base),
			replace: true,
			state: { listBehind: replaceBehind },
		});
		await settle(router);
		expect(listBehindOf(router.state.location.state)).toBe(1);

		// Filter change pushes entry (listBehind becomes 2)
		const pushBehind = listBehindCarried(
			listBehindOf(router.state.location.state),
			false,
		);
		void router.navigate({
			...placeLink({ kind: "author", id: "12" }),
			search: { q: "dune", tags: [3] },
			state: { listBehind: pushBehind },
		});
		await settle(router);
		const behind = listBehindOf(router.state.location.state);
		expect(behind).toBe(2);

		// Section link goes back `behind` entries straight to /authors
		router.history.go(-(behind ?? 0));
		await settle(router);
		expect(router.state.location.pathname).toBe("/authors");
	});
});
