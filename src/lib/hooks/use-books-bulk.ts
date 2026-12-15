import { BOOK_COMMAND } from "@/lib/book-menu";
import type { BookGridFilter } from "@/lib/book-page-cache";
import {
	type BulkItem,
	BULK_BAR_MIN,
	type BulkShelfOptions,
	bulkItems,
	shelfMenuEntries,
} from "@/lib/bulk-actions";
import type { ContextMenuEntry } from "@/lib/context-menu";
import { useBookSelectionActions } from "@/lib/hooks/use-book-selection";
import { useBulkEdit } from "@/lib/hooks/use-bulk-edit";
import type { OpenShelf } from "@/lib/hooks/use-open-shelf";
import {
	addSelectionToShelf,
	removeSelectionFromShelf,
} from "@/lib/hooks/use-shelf-members";
import type { Option } from "@/lib/option";
import { shelvesToAddTo } from "@/lib/shelf-members";
import { useSettings } from "@/stores/settings/store";

export interface BooksBulkOptions {
	touchSelection: boolean;
	exitSelectMode: () => void;
	selectedCount: number;
	openShelf: Option<OpenShelf>;
	libraryId: string | undefined;
	filter: BookGridFilter;
}

export interface BooksBulk {
	bulkEdit: ReturnType<typeof useBulkEdit>;
	afterBulkAction: (() => void) | undefined;
	shelfEntries: () => ContextMenuEntry[];
	bulkBarItems: BulkItem[];
}

/** The page's bulk selection: menu actions, shelf options, and the edit dialog. */
export const useBooksBulk = ({
	touchSelection,
	exitSelectMode,
	selectedCount,
	openShelf,
	libraryId,
	filter,
}: BooksBulkOptions): BooksBulk => {
	const afterBulkAction = touchSelection ? exitSelectMode : undefined;
	const selectionActions = useBookSelectionActions(afterBulkAction);
	const bulkEdit = useBulkEdit(afterBulkAction);
	const smartShelves = useSettings((s) => s.smartShelves);
	const selectionEntries =
		selectedCount >= BULK_BAR_MIN ? selectionActions.menuEntries() : [];
	const canEditBooks = selectionEntries.some(
		(entry) =>
			entry.type !== "separator" && entry.id === BOOK_COMMAND.toggleFinished,
	);
	// Edit… opens one book's own editor; several share the bulk dialog.
	const editOne = selectionEntries.find(
		(entry) => entry.type !== "separator" && entry.id === BOOK_COMMAND.edit,
	);
	const onEditSelection = !canEditBooks
		? null
		: selectedCount === 1
			? editOne === undefined || editOne.type === "separator"
				? null
				: editOne.onSelect
			: bulkEdit.start;
	const shelfOptions = (): BulkShelfOptions => ({
		shelves: shelvesToAddTo(smartShelves, libraryId).filter(
			(shelf) => !openShelf.isSome || shelf.id !== openShelf.value.shelf.id,
		),
		addToShelf: (shelf) => {
			const adding = addSelectionToShelf(shelf, libraryId);
			if (afterBulkAction === undefined) void adding;
			else void adding.then(afterBulkAction);
		},
		removeFromShelf: openShelf.isSome
			? () => {
					const removing = removeSelectionFromShelf(
						openShelf.value.shelf,
						filter,
						libraryId,
					);
					if (afterBulkAction === undefined) void removing;
					else void removing.then(afterBulkAction);
				}
			: null,
	});
	return {
		bulkEdit,
		afterBulkAction,
		shelfEntries: () => shelfMenuEntries(shelfOptions()),
		bulkBarItems: bulkItems(selectionEntries, onEditSelection, shelfOptions()),
	};
};
