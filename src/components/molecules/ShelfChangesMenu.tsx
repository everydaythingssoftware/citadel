import { forwardRef } from "react";
import { MenuButton } from "@/components/ui";
import {
	SHELF_CHANGES_LABEL,
	type ShelfChangeActions,
	shelfChangeEntries,
} from "@/lib/shelf-changes-menu";
import styles from "./ShelfChangesMenu.module.css";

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
		{SHELF_CHANGES_LABEL}
	</MenuButton>
));

ShelfChangesMenu.displayName = "ShelfChangesMenu";
