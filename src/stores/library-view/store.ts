import { create } from "zustand";
import type { LibraryBookSortOrderKey } from "@/lib/platform/settings/types";

const PREFS_KEY = "book-form-prefs";

export const LibraryBookSortOrder = {
	nameAz: "name-asc",
	nameZa: "name-desc",
	authorAz: "author-asc",
	authorZa: "author-desc",
	addedNewest: "added-desc",
	addedOldest: "added-asc",
} as const satisfies Record<LibraryBookSortOrderKey, string>;

export type { LibraryBookSortOrderKey };
export type LibraryBookView = "grid" | "list";

/**
 * How the book pages look by default, remembered across launches. A
 * shelf's page shows its own saved sort and unread-only instead, and every
 * page's search text and added filters live in its URL.
 */
export interface LibraryViewState {
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	view: LibraryBookView;

	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
	setView: (view: LibraryBookView) => void;
	/** All Books shows every book: unread-only is turned off. */
	resetToAllBooks: () => void;
}

type StoredPrefs = Pick<LibraryViewState, "sortOrder" | "hideRead" | "view">;

// Prefs saved by earlier versions also hold `query` and `activeShelfId`;
// they are read past and dropped at the next save.
const loadInitial = (): StoredPrefs => {
	const defaults: StoredPrefs = {
		sortOrder: "authorAz",
		hideRead: false,
		view: "grid",
	};

	try {
		const stored = window.localStorage.getItem(PREFS_KEY);
		if (!stored) return defaults;
		const parsed = JSON.parse(stored) as Partial<StoredPrefs>;
		return {
			sortOrder:
				parsed.sortOrder && parsed.sortOrder in LibraryBookSortOrder
					? parsed.sortOrder
					: defaults.sortOrder,
			hideRead:
				typeof parsed.hideRead === "boolean"
					? parsed.hideRead
					: defaults.hideRead,
			view: parsed.view === "list" ? "list" : defaults.view,
		};
	} catch (_e) {
		return defaults;
	}
};

const persist = (state: LibraryViewState) => {
	const prefs: StoredPrefs = {
		sortOrder: state.sortOrder,
		hideRead: state.hideRead,
		view: state.view,
	};
	window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
};

export const useLibraryView = create<LibraryViewState>((set, get) => ({
	...loadInitial(),

	setSortOrder: (sortOrder) => {
		set({ sortOrder });
		persist(get());
	},
	setHideRead: (hideRead) => {
		set({ hideRead });
		persist(get());
	},
	setView: (view) => {
		set({ view });
		persist(get());
	},
	resetToAllBooks: () => {
		set({ hideRead: false });
		persist(get());
	},
}));
