import { Button, SplitButton, Tooltip } from "@/components/ui";
import type { ContextMenuEntry } from "@/lib/context-menu";
import styles from "./FilterBarActions.module.css";

export interface ShortcutLabel {
	label: string;
	aria: string;
}

export interface FilterBarActionsProps {
	/** Something besides the place filters the page. */
	filtered: boolean;
	/** A shelf is open here, in edit mode: the bar shows only then. */
	onShelf: boolean;
	/** A saved shelf is open here, browsing its View filters. */
	shelfOpen?: boolean;
	/**
	 * Edit mode changed something Revert puts back: the rules, or the books
	 * added and left out (saved as they change).
	 */
	canRevert: boolean;
	onRevert: () => void;
	onUpdate: () => void;
	onSaveAsNew: () => void;
	/** Leaves the shelf's edit mode, with nothing to save. */
	onDone: () => void;
	updateShortcut?: ShortcutLabel;
	saveAsNewShortcut?: ShortcutLabel;
}

export interface FilterBarActionsViewProps extends FilterBarActionsProps {
	/** Touch devices omit keyboard shortcuts and use fingertip targets. */
	coarsePointer: boolean;
}

/**
 * The end of the chip bar. Off a shelf, Save… once something is filtered
 * (Clear sits by Filter, `ClearFilters`); on a shelf with filters laid
 * over it that would add to its rules, Update shelf, whose chevron offers
 * Save as New Shelf…. On a shelf in edit mode, Revert, dimmed until
 * something changes, then Done; once something has (the rules, or the books
 * added and left out), Save in Done's place, whose chevron offers the same.
 */
export const FilterBarActionsView = ({
	filtered,
	onShelf,
	shelfOpen = false,
	canRevert,
	onRevert,
	onUpdate,
	onSaveAsNew,
	onDone,
	updateShortcut,
	saveAsNewShortcut,
	coarsePointer,
}: FilterBarActionsViewProps) => {
	if (onShelf)
		return (
			<div className={styles.actions}>
				{/* Always there while editing, so the way back is in view;
				    with nothing changed there is nothing to revert. */}
				<Tooltip label="Discard the changes made while editing">
					<Button
						variant="subtle"
						className={styles.action}
						disabled={!canRevert}
						onClick={onRevert}
					>
						Revert
					</Button>
				</Tooltip>
				{canRevert ? (
					<SaveSplit
						label="Save"
						title="Save the shelf"
						coarsePointer={coarsePointer}
						onUpdate={onUpdate}
						onSaveAsNew={onSaveAsNew}
						updateShortcut={updateShortcut}
						saveAsNewShortcut={saveAsNewShortcut}
					/>
				) : (
					<Tooltip label="Stop editing the shelf">
						<Button
							variant="default"
							className={styles.action}
							onClick={onDone}
						>
							Done
						</Button>
					</Tooltip>
				)}
			</div>
		);
	if (!filtered) return null;
	if (shelfOpen)
		return (
			<div className={styles.actions}>
				<SaveSplit
					label="Update shelf"
					title="Add these filters to the shelf"
					coarsePointer={coarsePointer}
					onUpdate={onUpdate}
					onSaveAsNew={onSaveAsNew}
					updateShortcut={updateShortcut}
					saveAsNewShortcut={saveAsNewShortcut}
				/>
			</div>
		);
	return (
		<div className={styles.actions}>
			<Tooltip
				label={
					saveAsNewShortcut === undefined || coarsePointer
						? "Save as a shelf"
						: `Save as a shelf (${saveAsNewShortcut.label})`
				}
			>
				<Button
					variant="default"
					className={styles.action}
					onClick={onSaveAsNew}
					aria-label="Save as shelf…"
					aria-keyshortcuts={saveAsNewShortcut?.aria}
				>
					Save…
				</Button>
			</Tooltip>
		</div>
	);
};

/**
 * Clear, between Filter and the chips once something is filtered: it
 * empties what Filter put there, so it sits beside it. On a phone the ×
 * joins Filter as one split pill inside FilterMenu.
 */
export const ClearFilters = ({
	shown,
	onClear,
}: {
	shown: boolean;
	onClear: () => void;
}) =>
	shown ? (
		<Button variant="subtle" className={styles.action} onClick={onClear}>
			Clear
		</Button>
	) : null;

/**
 * Saves the open shelf; its chevron offers Update Shelf and Save as New
 * Shelf…: a shelf's draft in edit mode, or the filters laid over it.
 */
const SaveSplit = ({
	label,
	title,
	coarsePointer,
	onUpdate,
	onSaveAsNew,
	updateShortcut,
	saveAsNewShortcut,
}: {
	label: string;
	title: string;
	coarsePointer: boolean;
	onUpdate: () => void;
	onSaveAsNew: () => void;
	updateShortcut?: ShortcutLabel;
	saveAsNewShortcut?: ShortcutLabel;
}) => (
	<SplitButton
		label={label}
		onClick={onUpdate}
		menuLabel="More ways to save"
		keyShortcuts={updateShortcut?.aria}
		title={
			updateShortcut === undefined || coarsePointer
				? title
				: `${title} (${updateShortcut.label})`
		}
		className={styles.action}
		items={(): ContextMenuEntry[] => [
			{
				id: "update-shelf",
				label: "Update Shelf",
				onSelect: onUpdate,
				shortcut: updateShortcut?.label,
				keyShortcuts: updateShortcut?.aria,
			},
			{
				id: "new-shelf",
				label: "Save as New Shelf…",
				onSelect: onSaveAsNew,
				shortcut: saveAsNewShortcut?.label,
				keyShortcuts: saveAsNewShortcut?.aria,
			},
		]}
	/>
);
