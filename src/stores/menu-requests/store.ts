import { create } from "zustand";
import type { LibraryBookSortOrderKey } from "@/lib/platform/settings/types";

/**
 * The mounted book page's own sort/unread handlers, which carry text still
 * being typed in its search field (before the 200 ms debounce settles).
 */
export interface BookPageFilterDelegate {
	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
}

let activeBookPageFilterDelegate: BookPageFilterDelegate | null = null;

export const registerBookPageFilterDelegate = (
	delegate: BookPageFilterDelegate,
): (() => void) => {
	activeBookPageFilterDelegate = delegate;
	return () => {
		if (activeBookPageFilterDelegate === delegate) {
			activeBookPageFilterDelegate = null;
		}
	};
};

export const getBookPageFilterDelegate = (): BookPageFilterDelegate | null =>
	activeBookPageFilterDelegate;

interface MenuRequestsState {
	/** Find was chosen; the Books page focuses its search once it shows. */
	findPending: boolean;
	/** New Shelf…: the Save as Shelf sheet is open. */
	shelfSheetOpen: boolean;
	/**
	 * Counts All Books being chosen. A book page drops text still being
	 * typed in its search field each time, as the URL may have nothing to
	 * change that would tell it.
	 */
	searchResets: number;
}

/**
 * Requests from the menu bar and the keyboard for flows that live in a
 * page or a dialog, which takes each one up when it is on screen.
 */
export const useMenuRequests = create<MenuRequestsState>(() => ({
	findPending: false,
	shelfSheetOpen: false,
	searchResets: 0,
}));

export const requestFind = () =>
	useMenuRequests.setState({ findPending: true });

export const setShelfSheetOpen = (shelfSheetOpen: boolean) =>
	useMenuRequests.setState({ shelfSheetOpen });

export const requestSearchReset = () =>
	useMenuRequests.setState((state) => ({
		searchResets: state.searchResets + 1,
	}));
