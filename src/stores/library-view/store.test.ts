import { afterEach, describe, expect, it, vi } from "vitest";
import type { FilterExpression } from "@/lib/filter-expression";
import type { SmartShelf } from "@/lib/platform/settings/types";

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

const shelf: SmartShelf = {
	id: "shelf-1",
	name: "Unread Sci-Fi",
	filter: { query: "sci-fi", sortOrder: "nameZa", hideRead: true },
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("useLibraryView", () => {
	it("uses defaults when storage is empty", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		const state = useLibraryView.getState();
		expect(state.query).toBe("");
		expect(state.sortOrder).toBe("authorAz");
		expect(state.hideRead).toBe(false);
		expect(state.view).toBe("grid");
		expect(state.activeShelfId).toBe(null);
	});

	it("remembers the layout and filters without persisting the active shelf id", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);
		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().setView("list");

		const restarted = await importStore(storage);
		expect(restarted.useLibraryView.getState()).toMatchObject({
			view: "list",
			activeShelfId: null,
			...shelf.filter,
		});
		expect(JSON.parse(storage.getItem(PREFS_KEY) ?? "{}")).not.toHaveProperty(
			"activeShelfId",
		);
		restarted.useLibraryView.getState().resetToAllBooks();
		expect(restarted.useLibraryView.getState().view).toBe("list");

		restarted.useLibraryView.getState().setView("grid");
		const switchedBack = await importStore(storage);
		expect(switchedBack.useLibraryView.getState().view).toBe("grid");
	});

	it("ignores and clears a legacy activeShelfId in stored prefs", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({ view: "list", query: "dune", activeShelfId: shelf.id }),
		);
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState().activeShelfId).toBeNull();
		expect(useLibraryView.getState().query).toBe("dune");
		const persisted = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}");
		expect(persisted).not.toHaveProperty("activeShelfId");
		expect(persisted.query).toBe("dune");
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
			JSON.stringify({ view: "table", query: "dune" }),
		);
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState()).toMatchObject({
			view: "grid",
			query: "dune",
		});
	});

	it("detachShelf drops the active shelf but keeps the filters", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);
		useLibraryView.getState().applyShelf(shelf);

		useLibraryView.getState().detachShelf();

		const state = useLibraryView.getState();
		expect(state.activeShelfId).toBe(null);
		expect(state.query).toBe("sci-fi");
		expect(state.sortOrder).toBe("nameZa");
		expect(JSON.parse(storage.getItem(PREFS_KEY) ?? "{}")).not.toHaveProperty(
			"activeShelfId",
		);
	});

	it("applyShelf sets the filter fields and in-memory activeShelfId, and persists filters", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);

		useLibraryView.getState().applyShelf(shelf);

		const state = useLibraryView.getState();
		expect(state.query).toBe("sci-fi");
		expect(state.sortOrder).toBe("nameZa");
		expect(state.hideRead).toBe(true);
		expect(state.activeShelfId).toBe("shelf-1");

		const persisted = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}");
		expect(persisted).toMatchObject({
			query: "sci-fi",
			sortOrder: "nameZa",
			hideRead: true,
		});
		expect(persisted).not.toHaveProperty("activeShelfId");
	});

	it("setQuery edits the open shelf, keeping it open", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().setQuery("dune");

		expect(useLibraryView.getState().query).toBe("dune");
		expect(useLibraryView.getState().activeShelfId).toBe(shelf.id);
	});

	it("setSortOrder edits the open shelf, keeping it open", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().setSortOrder("authorZa");

		expect(useLibraryView.getState().sortOrder).toBe("authorZa");
		expect(useLibraryView.getState().activeShelfId).toBe(shelf.id);
	});

	it("setHideRead edits the open shelf, keeping it open", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().setHideRead(false);

		expect(useLibraryView.getState().hideRead).toBe(false);
		expect(useLibraryView.getState().activeShelfId).toBe(shelf.id);
	});

	it("resetToAllBooks clears query, hideRead, and activeShelfId but keeps sort", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().resetToAllBooks();

		const state = useLibraryView.getState();
		expect(state.query).toBe("");
		expect(state.hideRead).toBe(false);
		expect(state.activeShelfId).toBe(null);
		expect(state.sortOrder).toBe("nameZa");
	});

	it("clearMissingActiveShelf detaches a shelf id that no longer exists but keeps filters", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().clearMissingActiveShelf(["some-other-shelf"]);

		const state = useLibraryView.getState();
		expect(state.activeShelfId).toBe(null);
		expect(state.query).toBe("sci-fi");
		expect(state.hideRead).toBe(true);

		const persisted = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}");
		expect(persisted).not.toHaveProperty("activeShelfId");
	});

	it("setActiveShelfId syncs the open shelf id in memory without persisting it", async () => {
		const storage = createFakeLocalStorage();
		const { useLibraryView } = await importStore(storage);

		useLibraryView.getState().setActiveShelfId("shelf-1");
		expect(useLibraryView.getState().activeShelfId).toBe("shelf-1");
		expect(JSON.parse(storage.getItem(PREFS_KEY) ?? "{}")).not.toHaveProperty(
			"activeShelfId",
		);

		useLibraryView.getState().setActiveShelfId(null);
		expect(useLibraryView.getState().activeShelfId).toBe(null);
	});

	it("clearMissingActiveShelf keeps an activeShelfId that still exists", async () => {
		const { useLibraryView } = await importStore(createFakeLocalStorage());

		useLibraryView.getState().applyShelf(shelf);
		useLibraryView.getState().clearMissingActiveShelf([shelf.id, "another"]);

		expect(useLibraryView.getState().activeShelfId).toBe(shelf.id);
	});

	it("restores persisted filters but not the open shelf on restart", async () => {
		const storage = createFakeLocalStorage();
		const first = await importStore(storage);
		first.useLibraryView.getState().applyShelf(shelf);

		const second = await importStore(storage);
		const state = second.useLibraryView.getState();
		expect(state.query).toBe("sci-fi");
		expect(state.sortOrder).toBe("nameZa");
		expect(state.hideRead).toBe(true);
		expect(state.activeShelfId).toBe(null);
	});

	it("does not persist grouped rules or restore them on reload", async () => {
		const rules: FilterExpression = {
			match: "all",
			items: [
				{
					kind: "group",
					match: "any",
					items: [
						{ kind: "condition", field: "tags", verb: "is", values: [1] },
						{ kind: "condition", field: "authors", verb: "is", values: ["a1"] },
					],
				},
			],
		};
		const storage = createFakeLocalStorage();
		const first = await importStore(storage);
		first.useLibraryView.getState().setFilters({ rules });

		const persisted = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}");
		expect(persisted).not.toHaveProperty("rules");

		const second = await importStore(storage);
		expect(second.useLibraryView.getState().rules).toBeNull();
	});

	it("ignores stale grouped rules stored before rules stopped persisting", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			PREFS_KEY,
			JSON.stringify({
				rules: {
					match: "all",
					items: [
						{
							kind: "group",
							match: "any",
							items: [
								{
									kind: "condition",
									field: "tags",
									verb: "is",
									values: [1],
								},
							],
						},
					],
				},
			}),
		);
		const { useLibraryView } = await importStore(storage);
		expect(useLibraryView.getState().rules).toBeNull();
	});
});
