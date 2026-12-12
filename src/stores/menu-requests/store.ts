import { create } from "zustand";
import type { LibraryBookView } from "@/stores/library-view/store";

interface MenuRequestsState {
	/** Find was chosen; the Books page focuses its search once it shows. */
	findPending: boolean;
	/** New Shelf…: the Save as Shelf sheet is open. */
	shelfSheetOpen: boolean;
	/**
	 * View > as Grid or as List: the Books page switches, keeping the
	 * selected book in place as its own Grid/List control does.
	 */
	viewRequest: LibraryBookView | null;
}

/**
 * Requests from the menu bar and the keyboard for flows that live in a
 * page or a dialog, which takes each one up when it is on screen.
 */
export const useMenuRequests = create<MenuRequestsState>(() => ({
	findPending: false,
	shelfSheetOpen: false,
	viewRequest: null,
}));

export const requestFind = () =>
	useMenuRequests.setState({ findPending: true });

export const setShelfSheetOpen = (shelfSheetOpen: boolean) =>
	useMenuRequests.setState({ shelfSheetOpen });

export const requestView = (viewRequest: LibraryBookView) =>
	useMenuRequests.setState({ viewRequest });
