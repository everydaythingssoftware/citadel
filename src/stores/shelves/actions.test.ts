import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyUndoHistory } from "@/lib/undo-history";
import { shelfUpdateUndo } from "@/lib/shelf-update-undo";
import type { SmartShelf } from "@/lib/platform/settings/types";

const service = vi.hoisted(() => ({
	list: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	rename: vi.fn(),
	delete: vi.fn(),
	reorder: vi.fn(),
	importLegacy: vi.fn(),
}));

vi.mock("@/lib/services/shelves", () => ({ shelves: service }));

const shelf = (name: string): SmartShelf => ({
	id: "s1",
	name,
	filter: { query: "", sortOrder: "authorAz", hideRead: false },
});

beforeEach(() => {
	for (const method of Object.values(service)) method.mockReset();
});

describe("shelf actions", () => {
	it("clears undo history on create, rename, update and delete", async () => {
		vi.resetModules();
		service.list.mockResolvedValue([shelf("Reading")]);
		const { useShelves } = await import("./store");
		await useShelves.getState().setLibrary("lib-a");
		const { registerUndo, useUndoStore } = await import("@/stores/undo/store");
		const {
			createSmartShelf,
			renameSmartShelf,
			updateSmartShelf,
			deleteSmartShelf,
		} = await import("./actions");
		const register = () =>
			registerUndo({ name: "A", undo: async () => {}, redo: async () => {} });

		service.create.mockResolvedValue(shelf("New"));
		register();
		await createSmartShelf("New", shelf("New").filter, "lib-a");
		expect(useUndoStore.getState().history).toEqual(emptyUndoHistory);

		service.rename.mockResolvedValue(shelf("Renamed"));
		register();
		await renameSmartShelf("s1", "Renamed");
		expect(useUndoStore.getState().history).toEqual(emptyUndoHistory);

		service.update.mockResolvedValue(shelf("Reading"));
		register();
		await updateSmartShelf("s1", shelf("Reading").filter);
		expect(useUndoStore.getState().history).toEqual(emptyUndoHistory);

		service.delete.mockResolvedValue(undefined);
		register();
		await deleteSmartShelf("s1");
		expect(useUndoStore.getState().history).toEqual(emptyUndoHistory);
	});

	it("fails undo after its write fails, leaving the shelf unchanged and history cleared", async () => {
		vi.resetModules();
		service.list.mockResolvedValue([shelf("Reading")]);
		const { useShelves } = await import("./store");
		await useShelves.getState().setLibrary("lib-a");
		const { updateSmartShelfWithUndo } = await import("./actions");
		const { registerUndo, undoLast, useUndoStore } = await import(
			"@/stores/undo/store"
		);
		const before = shelf("Reading").filter;
		const after = { ...before, query: "dune" };

		service.update.mockResolvedValueOnce({
			id: "s1",
			name: "Reading",
			filter: after,
		});
		await updateSmartShelfWithUndo("s1", after);
		const shown: (string | null)[] = [];
		registerUndo(
			shelfUpdateUndo<string>({
				before: { filter: before, layer: null },
				after: { filter: after, layer: null },
				write: (filter) => updateSmartShelfWithUndo("s1", filter),
				show: (layer) => shown.push(layer),
			}),
		);

		service.update.mockRejectedValueOnce(new Error("network down"));
		await expect(undoLast()).rejects.toThrow("network down");

		expect(useShelves.getState().shelves[0]?.filter).toEqual(after);
		expect(shown).toEqual([]);
		expect(useUndoStore.getState().history).toEqual(emptyUndoHistory);
	});
});
