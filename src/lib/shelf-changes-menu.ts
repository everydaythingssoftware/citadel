import type { ContextMenuEntry } from "@/lib/context-menu";

/** What the menu beside a changed shelf's name does. */
export interface ShelfChangeActions {
	/** Saves what the page shows as the shelf's filter, at once. */
	update: () => void;
	/** Goes back to the shelf as saved. */
	revert: () => void;
	/** Opens the sheet that names a new shelf. */
	saveAsNew: () => void;
}

/** What the menu is called, on its button and to assistive technology. */
export const SHELF_CHANGES_LABEL = "Edited";

/**
 * The menu of a shelf's page that differs from the shelf: the two things
 * to do with the changes, then, apart, keeping them as another shelf.
 */
export const shelfChangeEntries = ({
	update,
	revert,
	saveAsNew,
}: ShelfChangeActions): ContextMenuEntry[] => [
	{ id: "update", label: "Update Shelf", onSelect: update },
	{ id: "revert", label: "Revert", onSelect: revert },
	{ type: "separator", id: "save-group" },
	{ id: "save-as-new", label: "Save as New Shelf…", onSelect: saveAsNew },
];
