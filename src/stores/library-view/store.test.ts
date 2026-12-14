import { afterEach, describe, expect, it, vi } from "vitest";

const PREFS_KEY = "book-form-prefs";

const createFakeLocalStorage = () => {
	const backing = new Map<string, string>();
	return {
		getItem: (key: string) => backing.get(key) ?? null,
		setItem: (key: string, value: string) => {
			backing.set(key, value);
		},
		removeItem: (key: string) => {
			backing.delete(key);
		},
		clear: () => {
			backing.clear();
		},
	};
};

type FakeLocalStorage = ReturnType<typeof createFakeLocalStorage>;

// The store reads window.localStorage at import time, so each test stubs a
// fake window and re-imports a fresh module instance.
const importStore = async (storage: FakeLocalStorage) => {
	vi.resetModules();
	vi.stubGlobal("window", { localStorage: storage });
	return await import("./store");
};

afterEach(() => {
	vi.unstubAllGlobals();
});

const stored = (storage: FakeLocalStorage): Record<string, unknown> =>
	JSON.parse(storage.getItem(PREFS_KEY) ?? "{}");

describe("useLibraryView", () => {
	it("uses defaults when storage is empty", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		const state = useLibraryView.getState();
		expect(state.sortOrder).toBe("authorAz");
		expect(state.hideRead).toBe(false);
		expect(state.view).toBe("grid");
	});

	it("remembers the layout without changing sort or unread-only", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);
		useLibraryView.getState().setSortOrder("nameZa");
		useLibraryView.getState().setHideRead(true);
		useLibraryView.getState().setView("list");

		const restarted = await importStore(storage);
		expect(restarted.useLibraryView.getState()).toMatchObject({
			view: "list",
			sortOrder: "nameZa",
			hideRead: true,
		});
		restarted.useLibraryView.getState().resetToAllBooks();
		expect(restarted.useLibraryView.getState().view).toBe("list");

		restarted.useLibraryView.getState().setView("grid");
		const switchedBack = await importStore(storage);
		expect(switchedBack.useLibraryView.getState().view).toBe("grid");
	});

	it("reads the grid's old saved name as the grid", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(PREFS_KEY, JSON.stringify({ view: "covers" }));
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState().view).toBe("grid");
	});

	it("falls back to the grid for an unknown saved layout", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({ view: "table", sortOrder: "nameAz" }),
		);
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState()).toMatchObject({
			view: "grid",
			sortOrder: "nameAz",
		});
	});

	it("falls back to the defaults for values it does not know", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({ sortOrder: "byColour", hideRead: "yes" }),
		);
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState()).toMatchObject({
			sortOrder: "authorAz",
			hideRead: false,
		});
	});

	it("loads prefs saved when the search text and open shelf were stored here", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({
				query: "sci-fi",
				sortOrder: "nameZa",
				hideRead: true,
				view: "list",
				activeShelfId: "shelf-1",
			}),
		);
		const { useLibraryView } = await importStore(storage);

		const state = useLibraryView.getState();
		expect(state).toMatchObject({
			sortOrder: "nameZa",
			hideRead: true,
			view: "list",
		});
		expect(state).not.toHaveProperty("query");
		expect(state).not.toHaveProperty("activeShelfId");
	});

	it("drops the old keys the next time it saves", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({ query: "sci-fi", activeShelfId: "shelf-1" }),
		);
		const { useLibraryView } = await importStore(storage);

		useLibraryView.getState().setView("list");

		expect(stored(storage)).toEqual({
			sortOrder: "authorAz",
			hideRead: false,
			view: "list",
		});
	});

	it("setSortOrder and setHideRead store the preference", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);

		useLibraryView.getState().setSortOrder("authorZa");
		useLibraryView.getState().setHideRead(true);

		expect(useLibraryView.getState()).toMatchObject({
			sortOrder: "authorZa",
			hideRead: true,
		});
		expect(stored(storage)).toMatchObject({
			sortOrder: "authorZa",
			hideRead: true,
		});
	});

	it("resetToAllBooks turns unread-only off and keeps sort and layout", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);
		useLibraryView.getState().setSortOrder("nameZa");
		useLibraryView.getState().setHideRead(true);
		useLibraryView.getState().setView("list");

		useLibraryView.getState().resetToAllBooks();

		expect(useLibraryView.getState()).toMatchObject({
			sortOrder: "nameZa",
			hideRead: false,
			view: "list",
		});
		expect(stored(storage)).toEqual({
			sortOrder: "nameZa",
			hideRead: false,
			view: "list",
		});
	});
});
