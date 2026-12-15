import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import type { UndoEntry } from "@/lib/undo-history";

/** Edit > Undo's name for Update shelf (⌘S). */
export const UPDATE_SHELF_UNDO = "Update Shelf";

/** The shelf on either side of an update: its rules, and what lay over it. */
export interface ShelfSide<TLayer> {
	filter: SmartShelfFilter;
	/** The temporary filters over the shelf; none where there were none. */
	layer: TLayer | null;
}

/**
 * Update shelf, undoable: Undo writes the rules back as they were and
 * lays the temporary filters folded into them over the shelf again;
 * Redo folds them in again. Books added and left out by hand are part of
 * the rules written, so they come back with them.
 */
export const shelfUpdateUndo = <TLayer>({
	before,
	after,
	write,
	show,
}: {
	before: ShelfSide<TLayer>;
	after: ShelfSide<TLayer>;
	write: (filter: SmartShelfFilter) => Promise<void>;
	/** Shows the shelf as written, with this layer over it (or none). */
	show: (layer: TLayer | null) => void;
}): UndoEntry => ({
	name: UPDATE_SHELF_UNDO,
	undo: async () => {
		await write(before.filter);
		show(before.layer);
	},
	redo: async () => {
		await write(after.filter);
		show(after.layer);
	},
});
