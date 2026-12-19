import type { OpenShelf } from "@/lib/hooks/use-open-shelf";
import type { Option } from "@/lib/option";
import { draftFromStatus } from "@/lib/shelf-sources";
import { shelfMembers } from "@/lib/shelf-members";
import { shownFromShelfFilter } from "@/lib/shelves";
import {
	canLeaveEditing,
	type ShelfChrome,
	shelfChrome,
	shelfEditing,
} from "@/lib/shelf-edit-mode";
import {
	initEditingShelfSources,
	setEditingShelf,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useSources } from "@/stores/sources/store";

export interface ShelfEditMode {
	/** The open shelf shows its rules and save controls. */
	editing: boolean;
	chrome: ShelfChrome;
	/** Edit Shelf. */
	enter: () => void;
	/** Saved or reverted: out of edit mode. */
	settle: () => void;
	/** Done or Escape: out of edit mode, if nothing is left to save. */
	leave: () => void;
	canLeave: boolean;
}

/** Whether the open shelf is in edit mode (see shelf-edit-mode). */
export const useShelfEditing = (openShelf: Option<OpenShelf>): boolean => {
	const editingShelfId = useShelfSession((s) => s.editingShelfId);
	return shelfEditing({
		shelfId: openShelf.isSome ? openShelf.value.shelf.id : null,
		editingShelfId,
		edited: openShelf.isSome && openShelf.value.edited,
	});
};

/** Which shelf the page is editing, and what that shows (see shelf-edit-mode). */
export const useShelfEditMode = (
	openShelf: Option<OpenShelf>,
): ShelfEditMode => {
	const shelf = openShelf.isSome ? openShelf.value.shelf : null;
	const shelfId = shelf !== null ? shelf.id : null;
	const edited = openShelf.isSome && openShelf.value.edited;
	const editing = useShelfEditing(openShelf);
	const canLeave = canLeaveEditing(editing, edited);
	return {
		editing,
		chrome: shelfChrome(shelfId !== null, editing),
		enter: () => {
			setEditingShelf(
				shelfId,
				shelf !== null ? shelfMembers(shelf.filter) : null,
				shelf !== null ? shownFromShelfFilter(shelf.filter) : null,
			);
			if (shelfId === null) return;
			const statuses = useSources.getState().byShelf[shelfId];
			if (statuses !== undefined) {
				initEditingShelfSources(shelfId, statuses.map(draftFromStatus));
			} else {
				void useSources.getState().loadShelfSources(shelfId);
			}
		},
		settle: () => setEditingShelf(null),
		leave: () => {
			if (canLeave) setEditingShelf(null);
		},
		canLeave,
	};
};
