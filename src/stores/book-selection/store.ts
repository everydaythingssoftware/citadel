import { create } from "zustand";
import type { LibraryBook } from "@/bindings";
import {
	type BookSelection,
	emptySelection,
	type GridPlace,
	type ParkedSelection,
	type SelectionAndDetails,
	restorableSelection,
	withoutBooks,
} from "@/lib/book-selection";

/** How many left pages' selections to keep for their way back. */
const PARKED_LIMIT = 8;

const NO_PARKED: ReadonlyMap<string, ParkedSelection> = new Map();

interface BookSelectionState extends SelectionAndDetails {
	/**
	 * The selection and details left pages had, by history entry, for coming
	 * Back to them. Not the live selection: the menus see none while the
	 * grid isn't showing. At most `PARKED_LIMIT`, least recently parked first.
	 */
	parked: ReadonlyMap<string, ParkedSelection>;
}

/**
 * The library grid's selection and the book its details show, outside
 * React so the menu bar acts on the same selection the grid shows.
 * `detailsBook` stays while the drawer slides closed.
 */
export const useBookSelectionStore = create<BookSelectionState>(() => ({
	selection: emptySelection,
	detailsBook: null,
	detailsOpen: false,
	parked: NO_PARKED,
}));

export const updateBookSelection = (
	update: (selection: BookSelection) => BookSelection,
) => {
	useBookSelectionStore.setState((state) => {
		const selection = update(state.selection);
		return selection === state.selection ? state : { selection };
	});
};

export const openBookDetails = (book: LibraryBook) =>
	useBookSelectionStore.setState({ detailsBook: book, detailsOpen: true });

export const closeBookDetails = () =>
	useBookSelectionStore.setState({ detailsOpen: false });

/** The open details follow the keyboard onto another book. */
export const followWithDetails = (book: LibraryBook) => {
	const { detailsOpen, detailsBook } = useBookSelectionStore.getState();
	if (detailsOpen && detailsBook?.id !== book.id)
		useBookSelectionStore.setState({ detailsBook: book });
};

/** Whether there is anything to come back to. */
const worthParking = ({
	selection,
	detailsBook,
	detailsOpen,
}: SelectionAndDetails): boolean =>
	detailsOpen ||
	detailsBook !== null ||
	selection.mode === "all" ||
	selection.ids.size > 0 ||
	selection.pending !== null;

/**
 * The parked state of the page at `place`, if any, which stops being
 * parked: the page is about to be the live one again. Returns it only when
 * it belongs to this library, entry and view; either way it is not kept.
 */
export const takeParkedSelection = (
	place: GridPlace,
): ParkedSelection | undefined => {
	const { parked } = useBookSelectionStore.getState();
	const entry = parked.get(place.entryKey);
	if (entry === undefined) return undefined;
	const next = new Map(parked);
	next.delete(place.entryKey);
	useBookSelectionStore.setState({ parked: next });
	return restorableSelection(entry, place) ?? undefined;
};

/** Keeps what was left on a page for coming Back to its history entry. */
export const parkSelection = (left: ParkedSelection): void => {
	const { parked } = useBookSelectionStore.getState();
	if (!worthParking(left)) {
		if (!parked.has(left.entryKey)) return;
		const next = new Map(parked);
		next.delete(left.entryKey);
		useBookSelectionStore.setState({ parked: next });
		return;
	}
	const next = new Map(parked);
	next.delete(left.entryKey);
	next.set(left.entryKey, left);
	while (next.size > PARKED_LIMIT) {
		const oldest = next.keys().next().value;
		if (oldest === undefined) break;
		next.delete(oldest);
	}
	useBookSelectionStore.setState({ parked: next });
};

/** Deleted books leave the selection and details, live and parked alike. */
export const forgetDeletedBooks = (ids: readonly LibraryBook["id"][]) =>
	useBookSelectionStore.setState((state) => ({
		...withoutBooks(state, ids),
		parked:
			state.parked.size === 0
				? state.parked
				: new Map(
						[...state.parked].map(([entry, left]) => [
							entry,
							withoutBooks(left, ids),
						]),
					),
	}));
