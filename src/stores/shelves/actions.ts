import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { clearUndoHistory } from "@/stores/undo/store";
import { useShelves } from "./store";

// Shelf changes can't be undone, so each clears the undo history
// (src/lib/undo-history.ts).
export const createSmartShelf = (
	name: string,
	filter: SmartShelfFilter,
	libraryId?: string,
): Promise<SmartShelf> => {
	clearUndoHistory();
	const id = libraryId ?? useShelves.getState().libraryId;
	if (id === null) return Promise.reject(new Error("No active library"));
	return useShelves.getState().createShelf(id, name, filter);
};

export const renameSmartShelf = (id: string, name: string): Promise<void> => {
	clearUndoHistory();
	return useShelves
		.getState()
		.renameShelf(id, name)
		.then(() => undefined);
};

export const updateSmartShelf = (
	id: string,
	filter: SmartShelfFilter,
): Promise<void> => {
	clearUndoHistory();
	return useShelves
		.getState()
		.updateShelf(id, filter)
		.then(() => undefined);
};

/**
 * A shelf change that registers its own Undo entry (Update shelf, books
 * added or left out), or is that entry's undo or redo: it keeps the
 * history, which clearing would empty under the step being run.
 */
export const updateSmartShelfWithUndo = (
	id: string,
	filter: SmartShelfFilter,
): Promise<void> =>
	useShelves
		.getState()
		.updateShelf(id, filter)
		.then(() => undefined);

export const deleteSmartShelf = (id: string): Promise<void> => {
	clearUndoHistory();
	return useShelves.getState().deleteShelf(id);
};

export const reorderSmartShelves = (
	libraryId: string,
	orderedIds: string[],
): Promise<void> => useShelves.getState().reorderShelves(libraryId, orderedIds);
