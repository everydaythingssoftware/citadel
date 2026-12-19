import { useState } from "react";
import { toast } from "@/components/ui";
import type { LibraryBook } from "@/bindings";
import type { MemberList } from "@/lib/hooks/use-shelf-members";
import { type MemberRow, memberRows } from "@/lib/shelf-member-chips";
import type { UndoEntry } from "@/lib/undo-history";
import { undoEntry } from "@/stores/undo/store";

export interface MemberPopover {
	open: boolean;
	setOpen: (open: boolean) => void;
	rows: MemberRow<LibraryBook>[];
	/** Takes the book off the list at once; its row offers Undo. */
	remove: (book: LibraryBook) => void;
	/** Undoes the removal from its row: the book is back in its place. */
	undo: (book: LibraryBook) => void;
}

/**
 * A member chip's popover: its rows hold still while it is open, a removed
 * book leaving "Removed … · Undo" where it stood until the popover closes.
 * Removing saves at once and registers Edit > Undo as well.
 */
export const useMemberPopover = (
	list: MemberList,
	removeBook: (id: string) => Promise<UndoEntry | null>,
): MemberPopover => {
	const [open, setOpenState] = useState(false);
	const [openedWith, setOpenedWith] = useState<LibraryBook[]>([]);
	const [removed, setRemoved] = useState<ReadonlyMap<string, UndoEntry | null>>(
		new Map(),
	);
	const [restoring, setRestoring] = useState<ReadonlySet<string>>(new Set());
	const setOpen = (next: boolean) => {
		setOpenState(next);
		setOpenedWith(next ? list.books : []);
		setRemoved(new Map());
		setRestoring(new Set());
	};
	const remove = (book: LibraryBook) => {
		setRemoved((current) => new Map(current).set(book.id, null));
		setRestoring((current) => {
			const next = new Set(current);
			next.delete(book.id);
			return next;
		});
		void removeBook(book.id).then((entry) => {
			setRemoved((current) => {
				if (!current.has(book.id)) return current;
				const next = new Map(current);
				if (entry === null) next.delete(book.id);
				else next.set(book.id, entry);
				return next;
			});
		});
	};
	const undo = (book: LibraryBook) => {
		const entry = removed.get(book.id);
		if (entry === undefined || entry === null) return;
		setRemoved((current) => {
			const next = new Map(current);
			next.delete(book.id);
			return next;
		});
		setRestoring((current) => new Set(current).add(book.id));
		void undoEntry(entry).catch((error: unknown) => {
			console.error(error);
			toast.show({
				title: "Couldn’t undo",
				message: error instanceof Error ? error.message : String(error),
			});
		});
	};
	return {
		open,
		setOpen,
		rows: memberRows({
			openedWith: open ? openedWith : list.books,
			current: list.books,
			removed: new Set(removed.keys()),
			restoring,
		}),
		remove,
		undo,
	};
};
