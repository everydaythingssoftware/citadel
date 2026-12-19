import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";

const service = vi.hoisted(() => ({
	list: vi.fn(),
	ensureDefault: vi.fn(),
	listForBook: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	rename: vi.fn(),
	delete: vi.fn(),
	reorder: vi.fn(),
	importLegacy: vi.fn(),
}));

vi.mock("@/lib/services/shelves", () => ({ shelves: service }));

const shelf = (
	id: string,
	name: string,
	filter: SmartShelfFilter = {
		query: "",
		sortOrder: "authorAz",
		hideRead: false,
	},
): SmartShelf => ({ id, name, filter });

const importStore = async () => {
	vi.resetModules();
	const { useShelves } = await import("./store");
	return useShelves;
};

const seed = async (shelves: SmartShelf[], libraryId = "lib-a") => {
	service.list.mockResolvedValue(shelves);
	const useShelves = await importStore();
	await useShelves.getState().setLibrary(libraryId);
	return useShelves;
};

beforeEach(() => {
	for (const method of Object.values(service)) method.mockReset();
	service.importLegacy.mockResolvedValue({ imported: [], skipped: [] });
});

describe("useShelves loading", () => {
	it("loads shelves for the active library and marks them loaded", async () => {
		const shelves = [shelf("s1", "Reading")];
		const useShelves = await seed(shelves);

		expect(service.list).toHaveBeenCalledWith("lib-a");
		const state = useShelves.getState();
		expect(state.shelves).toEqual(shelves);
		expect(state.libraryId).toBe("lib-a");
		expect(state.loaded).toBe(true);
		expect(state.error).toBeNull();
	});

	it("creates the default Unread shelf once when a new library has none", async () => {
		const unread = shelf("u1", "Unread");
		service.list.mockResolvedValue([]);
		service.ensureDefault.mockResolvedValue(unread);
		const useShelves = await importStore();
		await useShelves.getState().setLibrary("lib-a");

		expect(service.ensureDefault).toHaveBeenCalledWith("lib-a", {
			name: "Unread",
			filter: {
				query: "",
				sortOrder: "authorAz",
				hideRead: true,
				rules: {
					match: "all",
					items: [
						{
							kind: "condition",
							field: "status",
							verb: "is",
							values: ["Unread"],
						},
					],
				},
			},
		});
		expect(useShelves.getState().shelves).toEqual([unread]);
		expect(useShelves.getState().loaded).toBe(true);

		service.list.mockResolvedValue([]);
		await useShelves.getState().refresh();
		expect(service.ensureDefault).toHaveBeenCalledTimes(1);
	});

	it("does not bring back a deleted default shelf when the backend says it is settled", async () => {
		service.list.mockResolvedValue([]);
		service.ensureDefault.mockResolvedValue(null);
		const useShelves = await importStore();
		await useShelves.getState().setLibrary("lib-a");

		expect(useShelves.getState().shelves).toEqual([]);
		expect(useShelves.getState().loaded).toBe(true);
	});

	it("recovers the default shelf race by listing again after a create conflict", async () => {
		const unread = shelf("u1", "Unread");
		service.list.mockResolvedValueOnce([]).mockResolvedValueOnce([unread]);
		service.ensureDefault.mockRejectedValue(new Error("already exists"));
		const useShelves = await importStore();
		await useShelves.getState().setLibrary("lib-a");

		expect(useShelves.getState().shelves).toEqual([unread]);
		expect(useShelves.getState().loaded).toBe(true);
	});

	it("stores the error and stays unloaded when listing fails", async () => {
		service.list.mockRejectedValue(new Error("offline"));
		const useShelves = await importStore();
		await useShelves.getState().setLibrary("lib-a");

		expect(useShelves.getState().shelves).toEqual([]);
		expect(useShelves.getState().loaded).toBe(false);
		expect(useShelves.getState().error).toBe("offline");
	});

	it("invalidates shelves immediately when the active library switches", async () => {
		const useShelves = await seed([shelf("s1", "Reading")], "lib-a");
		let finish: (shelves: SmartShelf[]) => void = () => {};
		service.list.mockImplementation(
			() =>
				new Promise<SmartShelf[]>((resolve) => {
					finish = resolve;
				}),
		);

		const loading = useShelves.getState().setLibrary("lib-b");

		expect(useShelves.getState().shelves).toEqual([]);
		expect(useShelves.getState().loaded).toBe(false);
		expect(useShelves.getState().libraryId).toBe("lib-b");
		finish([shelf("b1", "Other")]);
		await loading;
		expect(useShelves.getState().shelves).toEqual([shelf("b1", "Other")]);
		expect(useShelves.getState().loaded).toBe(true);
	});

	it("ignores a list answer from a superseded library", async () => {
		let finishA: (shelves: SmartShelf[]) => void = () => {};
		service.list.mockImplementationOnce(
			() =>
				new Promise<SmartShelf[]>((resolve) => {
					finishA = resolve;
				}),
		);
		const useShelves = await importStore();
		const loadingA = useShelves.getState().setLibrary("lib-a");
		service.list.mockResolvedValueOnce([shelf("b1", "Other")]);
		await useShelves.getState().setLibrary("lib-b");
		finishA([shelf("a1", "Old")]);
		await loadingA;

		expect(useShelves.getState().libraryId).toBe("lib-b");
		expect(useShelves.getState().shelves).toEqual([shelf("b1", "Other")]);
	});

	it("clears editing and layer session state when the library switches", async () => {
		const useShelves = await seed([shelf("s1", "Reading")]);
		const { useShelfSession, setEditingShelf, setShelfLayer } = await import(
			"@/stores/library-view/shelf-session"
		);
		setEditingShelf("s1", { included: [], excluded: [] });
		setShelfLayer("s1", {
			filters: { route: {}, view: {} as never },
			query: "dune",
		});

		service.list.mockResolvedValue([]);
		await useShelves.getState().setLibrary("lib-b");

		expect(useShelfSession.getState().editingShelfId).toBeNull();
		expect(useShelfSession.getState().layerShelfId).toBeNull();
	});
});

describe("useShelves writes", () => {
	it("updates the list from each write's response, not before it resolves", async () => {
		const before = shelf("s1", "Reading");
		const useShelves = await seed([before]);
		let finish: (shelf: SmartShelf) => void = () => {};
		service.update.mockImplementation(
			() =>
				new Promise<SmartShelf>((resolve) => {
					finish = resolve;
				}),
		);
		const changed: SmartShelf = {
			...before,
			name: "Reading now",
			filter: { ...before.filter, query: "dune" },
		};
		const updating = useShelves.getState().updateShelf("s1", changed.filter);

		expect(useShelves.getState().shelves).toEqual([before]);
		finish(changed);
		await updating;
		expect(useShelves.getState().shelves).toEqual([changed]);
	});

	it("leaves the shelf unchanged when a write fails", async () => {
		const before = shelf("s1", "Reading");
		const useShelves = await seed([before]);
		service.update.mockRejectedValue(new Error("disk full"));

		await expect(
			useShelves.getState().updateShelf("s1", { ...before.filter, query: "x" }),
		).rejects.toThrow("disk full");
		expect(useShelves.getState().shelves).toEqual([before]);
	});

	it("creates, renames and deletes from responses", async () => {
		const first = shelf("s1", "Reading");
		const useShelves = await seed([first]);
		const created = shelf("s2", "Sci-Fi");
		service.create.mockResolvedValue(created);

		expect(
			await useShelves.getState().createShelf("lib-a", "  Sci-Fi  ", {
				...created.filter,
				query: "dune",
			}),
		).toEqual(created);
		expect(service.create).toHaveBeenCalledWith("lib-a", {
			name: "Sci-Fi",
			filter: { ...created.filter, query: "dune" },
		});
		expect(useShelves.getState().shelves).toEqual([first, created]);

		const renamed = { ...created, name: "Space Opera" };
		service.rename.mockResolvedValue(renamed);
		await useShelves.getState().renameShelf("s2", "  Space Opera  ");
		expect(service.rename).toHaveBeenCalledWith("s2", "Space Opera");
		expect(useShelves.getState().shelves).toEqual([first, renamed]);

		service.delete.mockResolvedValue(undefined);
		await useShelves.getState().deleteShelf("s1");
		expect(service.delete).toHaveBeenCalledWith("s1");
		expect(useShelves.getState().shelves).toEqual([renamed]);
	});

	it("validates names before writing", async () => {
		const useShelves = await seed([shelf("s1", "Reading")]);

		await expect(
			useShelves.getState().createShelf("lib-a", "   ", {
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
			}),
		).rejects.toThrow("Shelf name cannot be empty");
		await expect(useShelves.getState().renameShelf("s1", " ")).rejects.toThrow(
			"Shelf name cannot be empty",
		);
		await expect(
			useShelves.getState().renameShelf("missing", "Other"),
		).rejects.toThrow("No shelf with id missing");
		await expect(
			useShelves.getState().createShelf("lib-a", "reading", {
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
			}),
		).rejects.toThrow("A shelf named “reading” already exists.");
		expect(service.create).not.toHaveBeenCalled();
		expect(service.rename).not.toHaveBeenCalled();
	});

	it("reorders after the backend accepts the order", async () => {
		const a = shelf("a", "A");
		const b = shelf("b", "B");
		const useShelves = await seed([a, b]);
		let finish: () => void = () => {};
		service.reorder.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		const ordering = useShelves.getState().reorderShelves("lib-a", ["b", "a"]);
		expect(useShelves.getState().shelves).toEqual([a, b]);
		finish();
		await ordering;
		expect(useShelves.getState().shelves).toEqual([b, a]);

		service.reorder.mockRejectedValue(new Error("bad order"));
		await expect(
			useShelves.getState().reorderShelves("lib-a", ["a", "b"]),
		).rejects.toThrow("bad order");
		expect(useShelves.getState().shelves).toEqual([b, a]);
	});
});
