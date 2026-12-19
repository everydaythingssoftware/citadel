import { useEffect, useState } from "react";
import type { LibraryBook } from "@/bindings";
import { toast } from "@/components/ui";
import { pluralize } from "@/lib/book-count";
import { type BookGridFilter, toBookQuery } from "@/lib/book-page-cache";
import { resolveSelectedBooks } from "@/lib/hooks/use-book-selection";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	dropActionOf,
	inView,
	isChipDropKey,
	isLayerLeaveOutKey,
	PAGE_LEAVE_OUT_KEY,
	SHELF_DROP,
	shelfOfDropKey,
	shelfRowOf,
} from "@/lib/shelf-drop";
import { PUT_BACK } from "@/lib/shelf-member-chips";
import {
	addBooks,
	leaveOut,
	moveMembers,
	putBack,
	removeBooks,
	type ShelfMembers,
	shelfMembers,
	unInclude,
	withMembers,
} from "@/lib/shelf-members";
import {
	excludeConfirmation,
	feedsMatching,
	type MatchingFeed,
	sourceMatchedBookIds,
} from "@/lib/shelf-sources";
import { updateSmartShelfWithUndo } from "@/stores/shelves/actions";
import { useShelves } from "@/stores/shelves/store";
import { useLibraryStore } from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { acknowledgeShelf } from "@/stores/shelf-drop/store";
import type { UndoEntry } from "@/lib/undo-history";
import { registerUndo } from "@/stores/undo/store";
import {
	layerFor,
	setShelfLayer,
	useShelfSession,
} from "@/stores/library-view/shelf-session";

const failed = (error: unknown) =>
	toast.show({
		title: "Couldn’t change the shelf",
		message: error instanceof Error ? error.message : String(error),
	});

/** Stores the shelf's members, keeping its rules as they are now. */
const saveMembers = (
	shelfId: string,
	members: ShelfMembers,
	libraryId: string | undefined,
): Promise<void> => {
	const shelf = useShelves
		.getState()
		.shelves.find((candidate) => candidate.id === shelfId);
	if (shelf === undefined) return Promise.resolve();
	return updateSmartShelfWithUndo(
		shelfId,
		withMembers(shelf.filter, members, libraryId),
	);
};

/**
 * Changes a shelf's members at once, with Undo: each step puts back the
 * members as they were, whatever happened to the rules meanwhile.
 */
const changeMembers = async (
	shelf: SmartShelf,
	change: (members: ShelfMembers) => ShelfMembers,
	undoName: string,
	libraryId: string | undefined,
	confirmation?: string,
): Promise<UndoEntry | null> => {
	const current =
		useShelves
			.getState()
			.shelves.find((candidate) => candidate.id === shelf.id) ?? shelf;
	const before = shelfMembers(current.filter);
	const after = change(before);
	const entry: UndoEntry = {
		name: undoName,
		...(confirmation !== undefined && { confirmation }),
		undo: () => saveMembers(shelf.id, before, libraryId),
		redo: () => saveMembers(shelf.id, after, libraryId),
	};
	try {
		await saveMembers(shelf.id, after, libraryId);
		registerUndo(entry);
		return entry;
	} catch (error) {
		failed(error);
		return null;
	}
};

/**
 * Of `ids`, the books the rules alone keep: each one would leave the
 * total unchanged if added by hand. One count for the rules, then one per
 * book; a selection is small.
 */
const keptByRules = async (
	rules: BookGridFilter,
	ids: readonly string[],
): Promise<Set<string>> => {
	const library = useLibraryStore.getState().library;
	const kept = new Set<string>();
	if (library === null || ids.length === 0) return kept;
	const query = {
		...toBookQuery({ ...rules, includeBookIds: [], excludeBookIds: [] }, 0),
		limit: 0,
		offset: 0,
	};
	const { total } = await library.queryBooks(query);
	for (const id of ids) {
		const page = await library.queryBooks({ ...query, include_book_ids: [id] });
		if (page.total === total) kept.add(id);
	}
	return kept;
};

/**
 * Add to Shelf, from the bulk bar, the books' menu or a drop on the
 * sidebar. The shelf's row says it took them when it is in view; otherwise
 * a banner says where they went, with Undo.
 */
export const addSelectionToShelf = async (
	shelf: SmartShelf,
	libraryId: string | undefined,
	/**
	 * A drop target that shows the books arrive itself (the shelf's "is any
	 * of" chip): it lights up, and no banner says where they went.
	 */
	confirmedBy?: string,
): Promise<void> => {
	let ids: string[];
	try {
		ids = (await resolveSelectedBooks()).map((book) => book.id);
	} catch (error) {
		failed(error);
		return;
	}
	if (ids.length === 0) return;
	const entry = await changeMembers(
		shelf,
		(members) => addBooks(members, ids),
		"Add to Shelf",
		libraryId,
	);
	if (entry === null) return;
	if (confirmedBy !== undefined) {
		acknowledgeShelf(confirmedBy, ids.length);
		return;
	}
	const row = shelfRowOf(shelf.id);
	if (row !== null && inView(row)) {
		acknowledgeShelf(shelf.id, ids.length);
		return;
	}
	toast.show({
		title: `Added ${pluralize(ids.length, "book")} to “${shelf.name}”`,
		action: {
			label: "Undo",
			onSelect: () => void entry.undo().catch(failed),
		},
	});
};

/**
 * Books dropped on the shelf's "Book is none of" chip: they leave the
 * shelf, the chip lights up to say it has them, and Edit > Undo puts them
 * back.
 */
const leaveSelectionOutOfShelf = async (
	shelf: SmartShelf,
	libraryId: string | undefined,
	confirmedBy: string,
): Promise<void> => {
	let ids: string[];
	try {
		ids = (await resolveSelectedBooks()).map((book) => book.id);
	} catch (error) {
		failed(error);
		return;
	}
	if (ids.length === 0) return;
	const entry = await changeMembers(
		shelf,
		(members) => leaveOut(members, ids),
		"Leave Out of Shelf",
		libraryId,
	);
	if (entry !== null) acknowledgeShelf(confirmedBy, -ids.length);
};

/**
 * Changes the page's own "Book is none of" list, off a shelf, at once,
 * with Undo. A filter for now: nothing is saved.
 */
const changeLeftOut = (
	change: (ids: readonly string[]) => readonly string[],
	undoName: string,
): UndoEntry => {
	const { leftOutBooks, setLeftOutBooks } = useLibraryView.getState();
	const before = leftOutBooks;
	const after = change(before);
	const entry: UndoEntry = {
		name: undoName,
		undo: async () => setLeftOutBooks(before),
		redo: async () => setLeftOutBooks(after),
	};
	setLeftOutBooks(after);
	registerUndo(entry);
	return entry;
};

const leftOutOf = (
	change: (members: ShelfMembers) => ShelfMembers,
): ((ids: readonly string[]) => readonly string[]) => {
	return (ids) => change({ included: [], excluded: [...ids] }).excluded;
};

/** The page's "Book is none of" undo names: Edit > Undo Leave Out. */
export const PAGE_LEAVE_OUT = {
	leaveOut: "Leave Out",
	restore: "Include",
} as const;

/**
 * Changes the books temporarily left out of a shelf's View filters, with
 * Undo. A filter for now: the shelf itself is not touched.
 */
export const changeShelfLayerLeftOut = (
	shelfId: string,
	change: (ids: readonly string[]) => readonly string[],
	undoName: string,
): UndoEntry => {
	const before =
		layerFor(useShelfSession.getState(), shelfId).excludedBookIds ?? [];
	const after = change(before);
	const set = (excludedBookIds: readonly string[]) => {
		const current = layerFor(useShelfSession.getState(), shelfId);
		setShelfLayer(shelfId, { ...current, excludedBookIds });
	};
	const entry: UndoEntry = {
		name: undoName,
		undo: async () => set(before),
		redo: async () => set(after),
	};
	set(after);
	registerUndo(entry);
	return entry;
};

/**
 * Books dropped on a shelf's temporary "Exclude" chip: they leave the grid
 * through the shelf's View filters, the chip lights up, and Undo brings
 * them back without changing the saved shelf.
 */
export const leaveSelectionOutOfShelfLayer = async (
	shelfId: string,
	confirmedBy: string,
): Promise<void> => {
	let ids: string[];
	try {
		ids = (await resolveSelectedBooks()).map((book) => book.id);
	} catch (error) {
		failed(error);
		return;
	}
	if (ids.length === 0) return;
	changeShelfLayerLeftOut(
		shelfId,
		leftOutOf((members) => leaveOut(members, ids)),
		PAGE_LEAVE_OUT.leaveOut,
	);
	acknowledgeShelf(confirmedBy);
};

/**
 * Books dropped on the page's "Book is none of" chip, off a shelf: they
 * leave the grid and join the chip, which lights up; Undo brings them back.
 */
const leaveSelectionOutOfPage = async (): Promise<void> => {
	let ids: string[];
	try {
		ids = (await resolveSelectedBooks()).map((book) => book.id);
	} catch (error) {
		failed(error);
		return;
	}
	if (ids.length === 0) return;
	changeLeftOut(
		leftOutOf((members) => leaveOut(members, ids)),
		PAGE_LEAVE_OUT.leaveOut,
	);
	acknowledgeShelf(PAGE_LEAVE_OUT_KEY);
};

/**
 * Books dropped on a shelf's sidebar row or its "is any of" chip go on
 * it; on its "is none of" chip, they are left out of it. On the page's own
 * "is none of" chip, off a shelf, they are left out of the page for now.
 */
export const dropSelectionOnShelf = (
	dropKey: string,
	libraryId: string | undefined,
): Promise<void> => {
	if (dropKey === PAGE_LEAVE_OUT_KEY) return leaveSelectionOutOfPage();
	const shelfId = shelfOfDropKey(dropKey);
	if (isLayerLeaveOutKey(dropKey))
		return leaveSelectionOutOfShelfLayer(shelfId, dropKey);
	const shelf = useShelves
		.getState()
		.shelves.find((candidate) => candidate.id === shelfId);
	if (shelf === undefined) return Promise.resolve();
	if (dropActionOf(dropKey) === SHELF_DROP.leaveOut)
		return leaveSelectionOutOfShelf(shelf, libraryId, dropKey);
	return addSelectionToShelf(
		shelf,
		libraryId,
		isChipDropKey(dropKey) ? dropKey : undefined,
	);
};

/**
 * Remove from Shelf, on the shelf: the books leave the grid, which is all
 * the confirmation there is; Undo puts them back. Books a source matched
 * are excluded instead (Exclude from Shelf): a lasting change the grid
 * can't show, so it is said in place, with Undo, along with what it leaves
 * alone (the source's own list).
 */
export const removeSelectionFromShelf = async (
	shelf: SmartShelf,
	rules: BookGridFilter,
	libraryId: string | undefined,
	feeds: readonly MatchingFeed[] = [],
): Promise<void> => {
	const ids = (await resolveSelectedBooks()).map((book) => book.id);
	if (ids.length === 0) return;
	const members = shelfMembers(shelf.filter);
	const byHand = ids.filter((id) => members.included.includes(id));
	let kept: Set<string>;
	try {
		kept = await keptByRules(rules, byHand);
	} catch (error) {
		failed(error);
		return;
	}
	const matched = sourceMatchedBookIds(feeds);
	const fromSources = ids.filter((id) => matched.has(id));
	const excluding = fromSources.length > 0;
	const entry = await changeMembers(
		shelf,
		(current) => removeBooks(current, ids, (id) => kept.has(id)),
		excluding ? "Exclude from Shelf" : "Remove from Shelf",
		libraryId,
		excluding
			? excludeConfirmation({
					shelfName: shelf.name,
					count: ids.length,
					feeds: feedsMatching(feeds, fromSources),
				})
			: undefined,
	);
	if (entry !== null) acknowledgeShelf(shelf.id, -ids.length);
};

export interface MemberList {
	/** The books, as they load; ids not found are left out. */
	books: LibraryBook[];
	count: number;
}

export interface ShelfMemberRows {
	included: MemberList;
	excluded: MemberList;
	/** Undoes an addition by hand; resolves to its undo, once saved. */
	unInclude: (id: string) => Promise<UndoEntry | null>;
	/** Puts a left-out book back; resolves to its undo, once saved. */
	putBack: (id: string) => Promise<UndoEntry | null>;
	/** The chip's ×: no book is added by hand any more. */
	clearIncluded: () => void;
	/** The chip's ×: every left-out book goes back. */
	clearExcluded: () => void;
	/** A chip's operator: its books move to the other list. */
	move: (from: keyof ShelfMembers) => void;
}

/** The books of `ids`, loaded one by one while `enabled`. */
const useBooksById = (ids: readonly string[], enabled: boolean) => {
	const key = ids.join(",");
	const [books, setBooks] = useState<LibraryBook[]>([]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for the ids
	useEffect(() => {
		if (!enabled || ids.length === 0) {
			setBooks([]);
			return;
		}
		let cancelled = false;
		const library = useLibraryStore.getState().library;
		if (library === null) return;
		void Promise.all(
			ids.map((id) => library.getBook(id).catch(() => null)),
		).then((loaded) => {
			if (!cancelled)
				setBooks(loaded.filter((book): book is LibraryBook => book !== null));
		});
		return () => {
			cancelled = true;
		};
	}, [key, enabled]);
	return books;
};

/**
 * A shelf's "Book is any of" and "Book is none of" chips, in its edit
 * mode: the books in each, and taking each one off its list.
 */
export const useShelfMemberRows = (
	shelf: SmartShelf | null,
	enabled: boolean,
	libraryId: string | undefined,
): ShelfMemberRows => {
	const members =
		shelf === null
			? { included: [], excluded: [] }
			: shelfMembers(shelf.filter);
	const included = useBooksById(members.included, enabled);
	const excluded = useBooksById(members.excluded, enabled);
	const change =
		(
			apply: (current: ShelfMembers, id: string) => ShelfMembers,
			name: string,
			delta: number,
		) =>
		(id: string): Promise<UndoEntry | null> =>
			shelf === null
				? Promise.resolve(null)
				: changeMembers(
						shelf,
						(current) => apply(current, id),
						name,
						libraryId,
					).then((entry) => {
						if (entry !== null) acknowledgeShelf(shelf.id, delta);
						return entry;
					});
	const clear =
		(list: keyof ShelfMembers, name: string, delta: number) => () => {
			if (shelf === null) return;
			void changeMembers(
				shelf,
				(current) => ({ ...current, [list]: [] }),
				name,
				libraryId,
			).then((entry) => {
				if (entry !== null) acknowledgeShelf(shelf.id, delta);
			});
		};
	return {
		included: { books: included, count: members.included.length },
		excluded: { books: excluded, count: members.excluded.length },
		unInclude: change(unInclude, "Remove from Shelf", -1),
		putBack: change(putBack, PUT_BACK.undo, 1),
		clearIncluded: clear(
			"included",
			"Remove from Shelf",
			-members.included.length,
		),
		clearExcluded: clear("excluded", PUT_BACK.undo, members.excluded.length),
		move: (from) => {
			if (shelf === null) return;
			const delta =
				from === "included"
					? -members.included.length
					: members.excluded.length;
			void changeMembers(
				shelf,
				(current) => moveMembers(current, from),
				from === "included" ? "Leave Out of Shelf" : "Add to Shelf",
				libraryId,
			).then((entry) => {
				if (entry !== null) acknowledgeShelf(shelf.id, delta);
			});
		},
	};
};

/**
 * The page's own "Book is none of" chip, off a shelf: its books, and
 * taking them off it, each with Undo.
 */
export const usePageLeftOutRows = (
	enabled: boolean,
): Pick<ShelfMemberRows, "excluded" | "putBack" | "clearExcluded"> => {
	const ids = useLibraryView((state) => state.leftOutBooks);
	const books = useBooksById(ids, enabled);
	return {
		excluded: { books, count: ids.length },
		putBack: async (id) =>
			changeLeftOut(
				leftOutOf((members) => putBack(members, id)),
				PAGE_LEAVE_OUT.restore,
			),
		clearExcluded: () => {
			changeLeftOut(() => [], PAGE_LEAVE_OUT.restore);
		},
	};
};

/**
 * A shelf's temporary "Exclude" chip, from View filters: its books, and
 * taking them off it, each with Undo. The shelf stays as saved.
 */
export const useShelfLayerLeftOutRows = (
	shelfId: string,
	ids: readonly string[],
	enabled: boolean,
): Pick<ShelfMemberRows, "excluded" | "putBack" | "clearExcluded"> => {
	const books = useBooksById(ids, enabled);
	return {
		excluded: { books, count: ids.length },
		putBack: async (id) =>
			changeShelfLayerLeftOut(
				shelfId,
				leftOutOf((members) => putBack(members, id)),
				PAGE_LEAVE_OUT.restore,
			),
		clearExcluded: () => {
			changeShelfLayerLeftOut(shelfId, () => [], PAGE_LEAVE_OUT.restore);
		},
	};
};
