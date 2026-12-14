import { forwardRef } from "react";
import { MenuButton } from "@/components/ui";
import type { ContextMenuEntry } from "@/lib/context-menu";
import styles from "./ShelfChangesMenu.module.css";

interface ShelfChangeActions {
	update: () => void;
	revert: () => void;
	saveAsNew: () => void;
}

const shelfChangeEntries = ({
	update,
	revert,
	saveAsNew,
}: ShelfChangeActions): ContextMenuEntry[] => [
	{ id: "update", label: "Update Shelf", onSelect: update },
	{ id: "revert", label: "Revert", onSelect: revert },
	{ type: "separator", id: "save-group" },
	{ id: "save-as-new", label: "Save as New Shelf…", onSelect: saveAsNew },
];

/**
 * "Edited", right after the name of a shelf whose page differs from the
 * shelf: a pull-down with Update Shelf, Revert and Save as New Shelf….
 * Nothing else says the shelf is changed, and it shows only while it is.
 */
export const ShelfChangesMenu = forwardRef<
	HTMLButtonElement,
	ShelfChangeActions
>((actions, ref) => (
	<MenuButton
		ref={ref}
		className={styles.button}
		items={shelfChangeEntries(actions)}
		menuLabel="Shelf changes"
		title="This page differs from the saved shelf"
	>
		Edited
	</MenuButton>
));

ShelfChangesMenu.displayName = "ShelfChangesMenu";
