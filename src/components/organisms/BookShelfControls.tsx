import { useRef } from "react";
import { F7Bookmark } from "@/components/icons/F7Bookmark";
import { Button, Sheet, TextInput, Tooltip } from "@/components/ui";
import type { ShelfChanges } from "@/lib/hooks/use-book-page";
import type { NewShelfSheet } from "@/lib/hooks/use-shelf-actions";
import type { Option } from "@/lib/option";
import styles from "./BookShelfControls.module.css";

interface BookShelfControlsProps {
	/** The page is a shelf's. */
	onShelf: boolean;
	/** Update and Revert, when the shelf's page differs from the shelf. */
	changes: Option<ShelfChanges>;
	sheet: NewShelfSheet;
	/** What a new shelf would save, in words. */
	summary: string;
}

/**
 * A book page's shelf buttons and the sheet that names a new shelf. Off a
 * shelf's page: "Save as shelf…". On a shelf's page that differs from the
 * shelf: "Update shelf", "Revert" and "Save as new shelf…"; on one that
 * doesn't, nothing, as there is nothing to save. Library > New Shelf…
 * opens the sheet on any of them.
 */
export const BookShelfControls = ({
	onShelf,
	changes,
	sheet,
	summary,
}: BookShelfControlsProps) => {
	const saveButtonRef = useRef<HTMLButtonElement>(null);
	const offersSave = !onShelf || changes.isSome;
	const saveLabel = onShelf ? "Save as new shelf…" : "Save as shelf…";

	return (
		<>
			{offersSave && (
				<div className={styles.root}>
					{changes.isSome && (
						<>
							<Tooltip label="Save these changes to the shelf">
								<Button variant="default" onClick={changes.value.update}>
									Update shelf
								</Button>
							</Tooltip>
							<Tooltip label="Show the shelf as it was saved">
								<Button variant="subtle" onClick={changes.value.revert}>
									Revert
								</Button>
							</Tooltip>
						</>
					)}
					<Tooltip label="Keep these filters as a shelf in the sidebar">
						<Button
							ref={saveButtonRef}
							variant="subtle"
							className={styles.shelfButton}
							onClick={sheet.show}
						>
							<F7Bookmark
								aria-hidden="true"
								style={{ fontSize: "var(--ctd-text-body)" }}
							/>
							<span className={styles.shelfLabel}>{saveLabel}</span>
						</Button>
					</Tooltip>
				</div>
			)}
			<Sheet
				open={sheet.open}
				onOpenChange={(open) => {
					if (!open) sheet.close();
				}}
				title={onShelf ? "Save as new shelf" : "Save as shelf"}
				width={420}
				onCloseAutoFocus={(event) => {
					// The sheet has no Dialog.Trigger; return focus to the save
					// button ourselves, where there is one.
					if (saveButtonRef.current === null) return;
					event.preventDefault();
					saveButtonRef.current.focus();
				}}
			>
				<div className={styles.shelfForm}>
					<TextInput
						placeholder="Shelf name"
						aria-label="Shelf name"
						autoFocus
						value={sheet.name}
						error={sheet.error}
						onChange={(event) => sheet.editName(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter") void sheet.save();
						}}
					/>
					<span className={styles.shelfFormHint}>
						Saves the current filters: {summary}.
					</span>
					<div className={styles.shelfFormActions}>
						<Button variant="default" onClick={sheet.close}>
							Cancel
						</Button>
						<Button
							variant="primary"
							onClick={() => void sheet.save()}
							disabled={!sheet.canSave}
						>
							Save
						</Button>
					</div>
				</div>
			</Sheet>
		</>
	);
};
