import { BOOK_COMMAND, type BookMenuEntry } from "@/lib/book-menu";
import {
	type BookSelection,
	selectedBooks,
	unresolvedRange,
} from "@/lib/book-selection";
import type { ContextMenuEntry } from "@/lib/context-menu";
import type { LibraryBook } from "@/bindings";
import type { SmartShelf } from "@/lib/platform/settings/types";

/** The selection bar shows from this many books: one is a selection too. */
export const BULK_BAR_MIN = 1;

/**
 * One control of the floating selection bar: a button, or a button with a
 * menu (Add to shelf ▾). `label` is the bar's, sentence case; `menuLabel`
 * the same in title case, for a phone's More menu.
 */
export type BulkItem =
	| {
			kind: "button";
			id: string;
			label: string;
			menuLabel: string;
			destructive: boolean;
			onSelect: () => void;
	  }
	| {
			kind: "menu";
			id: string;
			label: string;
			menuLabel: string;
			disabled: boolean;
			items: () => ContextMenuEntry[];
	  };

export interface BulkShelfOptions {
	/** The shelves Add to shelf lists: this library's, less the open one. */
	shelves: readonly SmartShelf[];
	addToShelf: (shelf: SmartShelf) => void;
	/** On a shelf: Remove from shelf takes the books off it. */
	removeFromShelf: (() => void) | null;
	/**
	 * Some of the books are on the shelf because a source matched them:
	 * taking them off excludes them, so the action says Exclude.
	 */
	excludesSourceBooks: boolean;
}

/** Remove from shelf, or Exclude from shelf when source books are in it. */
const removeLabels = (excludes: boolean) =>
	excludes
		? { label: "Exclude from shelf", menuLabel: "Exclude from Shelf" }
		: { label: "Remove from shelf", menuLabel: "Remove from Shelf" };

/**
 * Whether taking the selection off the shelf excludes any book a source
 * matched. Books the grid hasn't loaded can't be checked, so a selection
 * reaching them counts as excluding when the shelf has source books.
 */
export const selectionExcludesSourceBooks = (
	selection: BookSelection,
	books: readonly (LibraryBook | undefined)[],
	matched: ReadonlySet<string>,
): boolean => {
	if (matched.size === 0) return false;
	if (selectedBooks(selection, books).some((book) => matched.has(book.id)))
		return true;
	const range = unresolvedRange(selection, books.length);
	if (range === null) return false;
	for (let index = range.start; index <= range.end; index++)
		if (books[index] === undefined) return true;
	return false;
};

const entryFor = (entries: readonly BookMenuEntry[], command: string) => {
	const entry = entries.find(
		(candidate) => candidate.type !== "separator" && candidate.id === command,
	);
	return entry === undefined || entry.type === "separator" ? undefined : entry;
};

const shelfItems = (options: BulkShelfOptions): ContextMenuEntry[] =>
	options.shelves.map((shelf) => ({
		id: `shelf-${shelf.id}`,
		label: shelf.name,
		onSelect: () => options.addToShelf(shelf),
	}));

/**
 * The selection bar, in order: Mark as finished (or unfinished), Add to
 * shelf ▾, Remove from shelf on a shelf, Edit… where the library can be
 * changed, and Delete…, red. Each is there only when it can act.
 */
export const bulkItems = (
	entries: readonly BookMenuEntry[],
	onEdit: (() => void) | null,
	shelves: BulkShelfOptions,
): BulkItem[] => {
	const finished = entryFor(entries, BOOK_COMMAND.toggleFinished);
	const remove = entryFor(entries, BOOK_COMMAND.delete);
	const items: BulkItem[] = [];
	if (finished !== undefined)
		items.push({
			kind: "button",
			id: BOOK_COMMAND.toggleFinished,
			label:
				finished.label === "Mark as Unfinished"
					? "Mark as unfinished"
					: "Mark as finished",
			menuLabel: finished.label,
			destructive: false,
			onSelect: finished.onSelect,
		});
	items.push({
		kind: "menu",
		id: "add-to-shelf",
		label: "Add to shelf",
		menuLabel: "Add to Shelf",
		disabled: shelves.shelves.length === 0,
		items: () => shelfItems(shelves),
	});
	if (shelves.removeFromShelf !== null)
		items.push({
			kind: "button",
			id: "remove-from-shelf",
			...removeLabels(shelves.excludesSourceBooks),
			destructive: false,
			onSelect: shelves.removeFromShelf,
		});
	if (onEdit !== null)
		items.push({
			kind: "button",
			id: "bulk-edit",
			label: "Edit…",
			menuLabel: "Edit…",
			destructive: false,
			onSelect: onEdit,
		});
	if (remove !== undefined)
		items.push({
			kind: "button",
			id: BOOK_COMMAND.delete,
			label: "Delete…",
			menuLabel: "Delete…",
			destructive: true,
			onSelect: remove.onSelect,
		});
	return items;
};

/** The actions a phone keeps as icon buttons in the bar itself. */
const PHONE_INLINE_IDS: ReadonlySet<string> = new Set([
	BOOK_COMMAND.toggleFinished,
	"add-to-shelf",
	"remove-from-shelf",
	"bulk-edit",
]);

/**
 * A phone's bar: the primary actions are icon buttons in the open, while
 * Delete… (and anything else that does not fit the primary set) stays in
 * More. More is omitted when nothing is folded.
 */
export const phoneBulkItems = (
	items: readonly BulkItem[],
): { inline: BulkItem[]; folded: BulkItem[] } => ({
	inline: items.filter((item) => PHONE_INLINE_IDS.has(item.id)),
	folded: items.filter((item) => !PHONE_INLINE_IDS.has(item.id)),
});

/**
 * How many of the bar's actions fit in `room`, each `widths[i]` wide, in
 * order: all when they do; otherwise as many as fit beside More (`more`
 * wide), which holds the rest. The bar never runs past its room.
 */
export const bulkItemsThatFit = ({
	widths,
	room,
	more,
}: {
	widths: readonly number[];
	room: number;
	more: number;
}): number => {
	const total = widths.reduce((sum, width) => sum + width, 0);
	if (total <= room) return widths.length;
	let used = more;
	let count = 0;
	for (const width of widths) {
		if (used + width > room) break;
		used += width;
		count += 1;
	}
	return count;
};

/**
 * More: on a phone every item of the bar, elsewhere those that don't fit
 * beside it; title case, Add to Shelf as a submenu, and Delete… set apart
 * at the end.
 */
export const bulkMoreMenu = (items: readonly BulkItem[]): ContextMenuEntry[] =>
	items.flatMap((item): ContextMenuEntry[] => {
		if (item.kind === "menu")
			return [
				{
					id: item.id,
					label: item.menuLabel,
					onSelect: () => {},
					disabled: item.disabled,
					submenu: item.items(),
				},
			];
		const entry: ContextMenuEntry = {
			id: item.id,
			label: item.menuLabel,
			destructive: item.destructive,
			onSelect: item.onSelect,
		};
		return item.destructive
			? [{ type: "separator", id: `${item.id}-separator` }, entry]
			: [entry];
	});

/**
 * Add to Shelf ▸ and, on a shelf, Remove from Shelf (Exclude from Shelf
 * for source books), for the books' right-click menu.
 */
export const shelfMenuEntries = (
	options: BulkShelfOptions,
): ContextMenuEntry[] => [
	{
		id: "add-to-shelf",
		label: "Add to Shelf",
		onSelect: () => {},
		disabled: options.shelves.length === 0,
		submenu: shelfItems(options),
	},
	...(options.removeFromShelf === null
		? []
		: [
				{
					id: "remove-from-shelf",
					label: removeLabels(options.excludesSourceBooks).menuLabel,
					onSelect: options.removeFromShelf,
				},
			]),
];
