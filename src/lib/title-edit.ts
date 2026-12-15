import type { ShelfRenameActions } from "@/lib/hooks/use-shelf-actions";
import type { SmartShelf } from "@/lib/platform/settings/types";

/** A title that turns into a field in place, as a Finder name does. */
export interface TitleEdit {
	editing: boolean;
	draft: string;
	error: string | null;
	start: () => void;
	change: (draft: string) => void;
	/** Return and leaving the field save; Escape cancels. */
	commit: () => void;
	cancel: () => void;
}

/** The page title's inline rename model while a shelf is open. */
export const shelfTitleEdit = (
	shelf: SmartShelf | null,
	rename: ShelfRenameActions,
): TitleEdit | undefined =>
	shelf === null
		? undefined
		: {
				editing:
					rename.editing.isSome && rename.editing.value.shelfId === shelf.id,
				draft: rename.editing.isSome ? rename.editing.value.draft : "",
				error: rename.editing.isSome ? rename.editing.value.error : null,
				start: () => rename.startRename(shelf),
				change: rename.editRename,
				commit: () => void rename.commitRename(),
				cancel: rename.cancelRename,
			};
