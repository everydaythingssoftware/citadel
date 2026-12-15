import { create } from "zustand";

/**
 * What the shelf sheet does: save the view as a new shelf, start an empty
 * one (New Shelf…), or duplicate one. Renaming happens in place.
 */
export type ShelfSheetMode =
	| { kind: "new" }
	| { kind: "empty" }
	| { kind: "duplicate"; shelfId: string };

interface MenuRequestsState {
	/** Find was chosen; the Books page focuses its search once it shows. */
	findPending: boolean;
	/** Update Shelf was chosen; the Books page saves its open shelf. */
	updateShelfPending: boolean;
	/** Save as New Shelf…, New Shelf… or Duplicate…: the sheet is open. */
	shelfSheetOpen: boolean;
	shelfSheetMode: ShelfSheetMode;
}

/**
 * Requests from the menu bar and the keyboard for flows that live in a
 * page or a dialog, which takes each one up when it is on screen.
 */
export const useMenuRequests = create<MenuRequestsState>(() => ({
	findPending: false,
	updateShelfPending: false,
	shelfSheetOpen: false,
	shelfSheetMode: { kind: "new" },
}));

export const requestFind = () =>
	useMenuRequests.setState({ findPending: true });

/** Opens the sheet to save the view as a new shelf, or closes it. */
export const setShelfSheetOpen = (shelfSheetOpen: boolean) =>
	useMenuRequests.setState(
		shelfSheetOpen
			? { shelfSheetOpen, shelfSheetMode: { kind: "new" } }
			: { shelfSheetOpen },
	);

export const openShelfSheet = (shelfSheetMode: ShelfSheetMode) =>
	useMenuRequests.setState({ shelfSheetOpen: true, shelfSheetMode });

export const requestShelfUpdate = () =>
	useMenuRequests.setState({ updateShelfPending: true });
