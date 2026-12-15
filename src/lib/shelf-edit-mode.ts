/**
 * A shelf shows its name and its books; its rules stay out of sight until
 * it is edited, as a saved view in Linear keeps its filters behind Edit
 * view. Out of edit mode, Filter and Find lay filters over the shelf for a
 * while (shelf-layer) without changing it. Pure: the session store keeps
 * which shelf is being edited, and the page reads the rest from here.
 */

export interface ShelfEditInput {
	/** The shelf open here, if any. */
	shelfId: string | null;
	/** The shelf being edited, as the page last set it. */
	editingShelfId: string | null;
	/** The open shelf shows something other than it saved: a draft. */
	edited: boolean;
}

/**
 * Whether the open shelf is in edit mode: chosen with Edit Shelf, or
 * changed some other way (typed into the find field, say). A changed shelf
 * stays in edit mode until saved or reverted, so a draft is never hidden.
 */
export const shelfEditing = ({
	shelfId,
	editingShelfId,
	edited,
}: ShelfEditInput): boolean =>
	shelfId !== null && (edited || editingShelfId === shelfId);

/** What the find row shows for the page as it is. */
export interface ShelfChrome {
	/**
	 * Filter and the chips act on a layer over the shelf, not its rules:
	 * on a shelf, out of edit mode.
	 */
	layered: boolean;
	/** The shelf's Revert and Save, or Done, in place of Clear and Save…. */
	shelfActions: boolean;
	/** A shelf's "Book is any of" and "Book is none of" chips. */
	members: boolean;
}

export const shelfChrome = (onShelf: boolean, editing: boolean): ShelfChrome =>
	onShelf
		? { layered: !editing, shelfActions: editing, members: editing }
		: { layered: false, shelfActions: false, members: false };

/**
 * Whether Escape or Done can leave edit mode now: only with nothing to
 * save, as a draft leaves by Save or Revert.
 */
export const canLeaveEditing = (editing: boolean, edited: boolean): boolean =>
	editing && !edited;
