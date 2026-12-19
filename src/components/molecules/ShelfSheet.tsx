import { Button, Sheet, TextInput } from "@/components/ui";
import type { ShelfSheetModel } from "@/lib/hooks/use-shelf-draft";
import styles from "./ShelfSheet.module.css";

/**
 * Save as shelf…, Save as new shelf… (Library > New Shelf…), Rename… and
 * Duplicate…: a name, nothing more.
 */
export const ShelfSheet = ({ sheet }: { sheet: ShelfSheetModel }) => (
	<Sheet
		open={sheet.open}
		onOpenChange={(open) => {
			if (!open) sheet.close();
		}}
		title={sheet.title}
		width={420}
		onCloseAutoFocus={(event) => {
			// The sheet has no Dialog.Trigger; focus goes back to the books,
			// which the shelf now shows. The find field would open its
			// suggestions over them.
			event.preventDefault();
			document
				.querySelector<HTMLElement>(
					"[data-owns-scroll] [data-collapses-header]",
				)
				?.focus();
		}}
	>
		<div className={styles.shelfForm}>
			<TextInput
				placeholder="Shelf name"
				aria-label="Shelf name"
				autoFocus
				onFocus={(event) => event.currentTarget.select()}
				value={sheet.name}
				error={sheet.error}
				onChange={(event) => sheet.setName(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") void sheet.submit();
				}}
			/>
			<div className={styles.shelfFormActions}>
				<Button variant="default" onClick={sheet.close}>
					Cancel
				</Button>
				<Button
					variant="primary"
					onClick={() => void sheet.submit()}
					disabled={sheet.name.trim().length === 0 || sheet.saving}
				>
					{sheet.confirmLabel}
				</Button>
			</div>
		</div>
	</Sheet>
);
