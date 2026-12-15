/**
 * A smart shelf's books added and left out by hand, as plain-English chips:
 * "Always include [covers] 3 books" (or "Include [covers] 3 books" on a
 * manual-only shelf with no rules) and "Exclude [cover] 1 book". Pure: the
 * chips and their popovers read from here.
 */
import { pluralize } from "@/lib/book-count";
import type { ShelfDropTarget } from "@/lib/hooks/use-shelf-drop";

export const MEMBER_CHIP = {
	included: "included",
	excluded: "excluded",
} as const;

export type MemberChipKind = (typeof MEMBER_CHIP)[keyof typeof MEMBER_CHIP];

/**
 * Taking a book off the "is none of" list: the row's button, what stands
 * in its place after, and Edit > Undo's name. One place to change the
 * words; "Include" says the book is included in what the rules keep.
 */
export const PUT_BACK = {
	action: "Include",
	done: "Included",
	undo: "Include on Shelf",
} as const;

/** The operator the other list reads: a chip's operator menu moves to it. */
export const otherMemberChip = (kind: MemberChipKind): MemberChipKind =>
	kind === MEMBER_CHIP.included ? MEMBER_CHIP.excluded : MEMBER_CHIP.included;

/** "Always include" (or "Include" without rules) / "Exclude". */
export const memberVerb = (kind: MemberChipKind, hasRules = true): string => {
	if (kind === MEMBER_CHIP.excluded) return "Exclude";
	return hasRules ? "Always include" : "Include";
};

/**
 * Which empty lists stand ready, as dashed chips, for the books being
 * dragged: only where dropping them would change the shelf. Books already
 * on it (all the shelf's own grid shows) gain nothing from "is any of";
 * books already left out gain nothing from "is none of". Known from the
 * drag's first frame, so no chip shows and then goes.
 */
export const memberDropOffers = ({
	dragged,
	onShelf,
	leftOut,
}: {
	dragged: readonly string[];
	onShelf: (id: string) => boolean;
	leftOut: (id: string) => boolean;
}): Record<MemberChipKind, boolean> => ({
	[MEMBER_CHIP.included]: dragged.some((id) => !onShelf(id)),
	[MEMBER_CHIP.excluded]: dragged.some((id) => !leftOut(id)),
});

/**
 * Outside a shelf's edit mode, the one member chip a page draws: "Book is
 * none of". On a shelf it is only a drop target, there while the books
 * dragged could be left out (dropping saves that, with Undo); edit mode
 * draws both chips itself. Off a shelf it is a filter for now: drawn with
 * its books once it has any, and while dragging over a page the filters
 * already narrow; never over every book, which no filter narrows.
 */
export const leaveOutChip = ({
	onShelf,
	editing,
	filtered,
	leftOut,
	dropping,
}: {
	onShelf: boolean;
	editing: boolean;
	/** Filters besides the page's place narrow it. */
	filtered: boolean;
	/** Books the page's own "is none of" holds, off a shelf. */
	leftOut: number;
	/** Books are being dragged that this chip could leave out. */
	dropping: boolean;
}): "list" | "drop" | null => {
	if (editing) return null;
	if (onShelf) {
		if (leftOut > 0) return "list";
		return dropping ? "drop" : null;
	}
	if (leftOut > 0) return "list";
	return filtered && dropping ? "drop" : null;
};

/** The chip's value: "3 books". */
export const memberCount = (count: number): string => pluralize(count, "book");

export interface MemberChipDrop extends ShelfDropTarget {
	/** The drop key the chip carries (`chipDropKey`). */
	key: string;
	/** Books are being dragged from the grid. */
	dragging: boolean;
}

/**
 * A drop target for a shelf book chip: the target's state, narrowed to
 * whether dropping books there would change anything.
 */
export const shelfChipDrop = (
	drop: ShelfDropTarget & { dragging: boolean },
	key: string,
	offered: boolean,
): MemberChipDrop => ({
	...drop,
	dragging: drop.dragging && offered,
	key,
});

/** One cover of the chip's little fan: its offset and its tilt. */
export interface FannedCover {
	x: number;
	rotate: number;
	/** Front covers stack above the ones behind. */
	z: number;
}

/** At most this many covers fan out in the chip. */
export const FAN_LIMIT = 3;

/**
 * The first few covers fanned out, as a hand holds books: one stands
 * straight; two lean apart; three spread round a straight middle one,
 * which sits in front.
 */
export const coverFan = (count: number, step = 6): FannedCover[] => {
	const shown = Math.max(0, Math.min(count, FAN_LIMIT));
	const tilts: Record<number, number[]> = {
		0: [],
		1: [0],
		2: [-7, 6],
		3: [-10, 0, 10],
	};
	const front = shown === 3 ? 1 : shown - 1;
	return (tilts[shown] ?? []).map((rotate, index) => ({
		x: index * step,
		rotate,
		z: shown - Math.abs(index - front),
	}));
};

/** A row of the chip's popover: a book, or what stands where one left. */
export type MemberRow<TBook extends { id: string }> =
	| { kind: "book"; book: TBook }
	| { kind: "removed"; book: TBook };

/**
 * The popover's rows, held still while it is open: the books as it opened,
 * then any added since. A book removed here leaves an Undo row in its
 * place; one being put back shows again at once; one gone some other way
 * (Edit > Undo of an addition) simply goes.
 */
export const memberRows = <TBook extends { id: string }>({
	openedWith,
	current,
	removed,
	restoring,
}: {
	openedWith: readonly TBook[];
	current: readonly TBook[];
	removed: ReadonlySet<string>;
	restoring: ReadonlySet<string>;
}): MemberRow<TBook>[] => {
	const now = new Map(current.map((book) => [book.id, book]));
	const opened = new Set(openedWith.map((book) => book.id));
	const rows: MemberRow<TBook>[] = [];
	for (const book of openedWith) {
		const present = now.get(book.id);
		if (present !== undefined && !removed.has(book.id))
			rows.push({ kind: "book", book: present });
		else if (removed.has(book.id)) rows.push({ kind: "removed", book });
		else if (restoring.has(book.id)) rows.push({ kind: "book", book });
	}
	for (const book of current)
		if (!opened.has(book.id)) rows.push({ kind: "book", book });
	return rows;
};
