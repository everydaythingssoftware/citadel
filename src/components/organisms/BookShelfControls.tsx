import { useRef } from "react";
import { F7Bookmark } from "@/components/icons/F7Bookmark";
import { Button, Sheet, TextInput, Tooltip } from "@/components/ui";
import type { NewShelfSheet } from "@/lib/hooks/use-shelf-actions";
import styles from "./BookShelfControls.module.css";

interface BookShelfControlsProps {
	/** The page is a shelf's. */
	onShelf: boolean;
	sheet: NewShelfSheet;
	/** What a new shelf would save, in words. */
	summary: string;
	/**
	 * Where focus goes when the sheet closes on a shelf's page, which has
	 * no "Save as shelf…" button to go back to.
	 */
	returnFocusRef: React.RefObject<HTMLElement | null>;
}

/**
 * A book page's "Save as shelf…" button and the sheet that names a new
 * shelf. A shelf's page has no button: its heading offers "Save as New
 * Shelf…" once the page differs from the shelf (`ShelfChangesMenu`).
 * Library > New Shelf… opens the sheet on any of them.
 */
export const BookShelfControls = ({
	onShelf,
	sheet,
	summary,
	returnFocusRef,
}: BookShelfControlsProps) => {
	const saveButtonRef = useRef<HTMLButtonElement>(null);

	return (
		<>
			{!onShelf && (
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
						<span className={styles.shelfLabel}>Save as shelf…</span>
					</Button>
				</Tooltip>
			)}
			<Sheet
				open={sheet.open}
				onOpenChange={(open) => {
					if (!open) sheet.close();
				}}
				title={onShelf ? "Save as new shelf" : "Save as shelf"}
				width={420}
				onCloseAutoFocus={(event) => {
					// The sheet has no Dialog.Trigger; return focus ourselves.
					const target = saveButtonRef.current ?? returnFocusRef.current;
					if (target === null) return;
					event.preventDefault();
					target.focus();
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
