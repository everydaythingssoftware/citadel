import { describe, expect, it } from "vitest";
import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import { shelfUpdateUndo, UPDATE_SHELF_UNDO } from "@/lib/shelf-update-undo";

const rules = (tags: number[]) => ({ tagIds: tags }) as SmartShelfFilter;

describe("Update shelf's Undo", () => {
	const setup = () => {
		const written: SmartShelfFilter[] = [];
		const shown: (string | null)[] = [];
		const entry = shelfUpdateUndo<string>({
			before: { filter: rules([1]), layer: "Format is EPUB" },
			after: { filter: rules([1, 2]), layer: null },
			write: async (filter) => {
				written.push(filter);
			},
			show: (layer) => shown.push(layer),
		});
		return { entry, written, shown };
	};

	it("is named for the menu", () => {
		expect(setup().entry.name).toBe(UPDATE_SHELF_UNDO);
		expect(UPDATE_SHELF_UNDO).toBe("Update Shelf");
	});

	it("puts the rules back and lays the folded filters over the shelf again", async () => {
		const { entry, written, shown } = setup();
		await entry.undo();
		expect(written).toEqual([rules([1])]);
		expect(shown).toEqual(["Format is EPUB"]);
	});

	it("folds them in again on Redo", async () => {
		const { entry, written, shown } = setup();
		await entry.undo();
		await entry.redo();
		expect(written.at(-1)).toEqual(rules([1, 2]));
		expect(shown.at(-1)).toBeNull();
	});

	it("rejects the undo when the write fails and does not show the old layer", async () => {
		const shown: (string | null)[] = [];
		const entry = shelfUpdateUndo<string>({
			before: { filter: rules([1]), layer: "Format is EPUB" },
			after: { filter: rules([1, 2]), layer: null },
			write: async () => {
				throw new Error("network down");
			},
			show: (layer) => shown.push(layer),
		});
		await expect(entry.undo()).rejects.toThrow("network down");
		expect(shown).toEqual([]);
	});
});
