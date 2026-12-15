import { AlertDialog, NoBreak } from "@/components/ui";
import type { ShelfDelete } from "@/lib/hooks/use-shelf-actions";

/** Delete…: names the shelf, and says the books stay (ADR 0014). */
export const DeleteShelfDialog = ({
	shelfDelete,
}: {
	shelfDelete: ShelfDelete;
}) => {
	const { confirming } = shelfDelete;
	return (
		<AlertDialog
			open={confirming.isSome}
			onOpenChange={(open) => {
				if (!open) shelfDelete.cancelDelete();
			}}
			title={
				<>
					Delete shelf{" "}
					<NoBreak>“{confirming.isSome ? confirming.value.name : ""}”</NoBreak>?
				</>
			}
			description="Your books stay in your library."
			confirmLabel="Delete"
			destructive
			onConfirm={shelfDelete.confirmDelete}
		/>
	);
};
