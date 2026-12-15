import { AlertDialog } from "@/components/ui";
import { useDeleteBooksDialog } from "@/lib/hooks/use-delete-books-dialog";

/** "Delete 2 books?" and, when files stayed behind, what to do about them. */
export const DeleteBooksDialogs = ({
	onDeleted,
}: {
	onDeleted?: () => void;
}) => {
	const dialog = useDeleteBooksDialog(onDeleted);
	return (
		<>
			<AlertDialog
				open={dialog.confirmOpen}
				onOpenChange={(open) => {
					if (!open) dialog.cancel();
				}}
				title={dialog.title}
				textAlign="left"
				description={dialog.copy.description}
				confirmLabel={dialog.copy.confirmLabel}
				destructive
				onConfirm={dialog.confirm}
			/>
			<AlertDialog
				open={dialog.problemOpen}
				onOpenChange={(open) => {
					if (!open) dialog.dismissProblem();
				}}
				title={dialog.problemTitle}
				textAlign="left"
				description={dialog.problemDescription}
				confirmLabel="OK"
				onConfirm={dialog.dismissProblem}
			/>
		</>
	);
};
