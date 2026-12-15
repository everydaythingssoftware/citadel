import type { ContextMenuEntry } from "@/lib/context-menu";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
} from "@/lib/platform/settings/types";

/** The Filter button's badge: applied chips plus a temporary left-out chip. */
export const filterBadgeCount = (
	chipCount: number,
	shelfActions: boolean,
	pageLeftOut: boolean,
): number => (shelfActions ? 0 : chipCount + (pageLeftOut ? 1 : 0));

/** Whether a sort key shows each book's added date. */
export const sortShowsAddedDate = (
	sortOrder: LibraryBookSortOrderKey,
): boolean => sortOrder === "addedNewest" || sortOrder === "addedOldest";
import {
	SERIES_ORDER,
	type SeriesOrder,
	type SortSelection,
	viewModeEntries,
	viewOptionEntries,
} from "@/lib/sort-menu";

/** Whether a place's books are shelved by series, in series order. */
export const booksSeriesOrder = (
	seriesId: number | undefined,
	authorId: string | undefined,
	bySeries: boolean,
): SeriesOrder =>
	seriesId !== undefined || authorId !== undefined
		? bySeries
			? SERIES_ORDER.on
			: SERIES_ORDER.off
		: SERIES_ORDER.none;

/** The Sort menu's handler: Series Order or a sort key. */
export const booksSortSelection = ({
	seriesOrder,
	setPlaceSeriesOrder,
	setSortOrder,
}: {
	seriesOrder: SeriesOrder;
	setPlaceSeriesOrder: (on: boolean) => void;
	setSortOrder: (order: LibraryBookSortOrderKey) => void;
}): ((selection: SortSelection) => void) => {
	return (selection) => {
		if (selection === "series") {
			setPlaceSeriesOrder(true);
			return;
		}
		if (seriesOrder !== SERIES_ORDER.none) setPlaceSeriesOrder(false);
		setSortOrder(selection);
	};
};

/** The View menu: a phone's Grid/List choices, then display options. */
export const booksViewMenu = ({
	phone,
	view,
	onViewChange,
	display,
	onToggleDisplay,
	showSeriesShelves,
}: {
	phone: boolean;
	view: "grid" | "list";
	onViewChange: (view: "grid" | "list") => void;
	display: { showCaptions: boolean; fadeRead: boolean };
	onToggleDisplay: (option: "showCaptions" | "fadeRead") => void;
	showSeriesShelves: boolean;
}): ContextMenuEntry[] => [
	...(phone
		? [
				...viewModeEntries(view, onViewChange),
				{ type: "separator" as const, id: "view-mode-separator" },
			]
		: []),
	...viewOptionEntries(display, onToggleDisplay, showSeriesShelves),
];

/** The shelf's "…" menu: Edit Shelf, Rename, Duplicate…, Delete…. */
export const shelfActionMenu = ({
	shelf,
	editing,
	phone,
	onEdit,
	onOpenFilters,
	onRename,
	onDuplicate,
	onRequestDelete,
}: {
	shelf: SmartShelf;
	editing: boolean;
	phone: boolean;
	onEdit: () => void;
	onOpenFilters: (open: boolean) => void;
	onRename: (shelf: SmartShelf) => void;
	onDuplicate: (shelf: SmartShelf) => void;
	onRequestDelete: (shelf: SmartShelf) => void;
}): ContextMenuEntry[] => [
	...(editing
		? []
		: [
				{
					id: "edit",
					label: "Edit Shelf",
					onSelect: () => {
						onEdit();
						if (phone) onOpenFilters(true);
					},
				},
				{ type: "separator" as const, id: "edit-separator" },
			]),
	{
		id: "rename",
		label: "Rename",
		onSelect: () => onRename(shelf),
	},
	{
		id: "duplicate",
		label: "Duplicate…",
		onSelect: () => onDuplicate(shelf),
	},
	{ type: "separator", id: "delete-separator" },
	{
		id: "delete",
		label: "Delete…",
		destructive: true,
		onSelect: () => onRequestDelete(shelf),
	},
];
