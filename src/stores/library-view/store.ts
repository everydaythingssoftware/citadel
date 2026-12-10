import { create } from "zustand";
import type { BookSequence, ReadState } from "@/bindings";
import { shelfLists } from "@/lib/shelves";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
} from "@/lib/platform/settings/types";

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

/** Filters set from the find row's chips and the Filter popover. */
export interface ViewFilters {
	/** Calibre language codes, e.g. `fra`; a book must have each. */
	languages: string[];
	/** File formats, e.g. `EPUB`; a book must have each. */
	formats: string[];
	sequence: BookSequence | null;
	/** Read only; Unread is `hideRead`, which shelves and the menu share. */
	readState: ReadState | null;
}

export const NO_VIEW_FILTERS: ViewFilters = {
	languages: [],
	formats: [],
	sequence: null,
	readState: null,
};

export interface LibraryViewState extends ViewFilters {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	activeShelfId: string | null;
	/** An author's page shelves their books by series (Sort > Series Order). */
	authorSeriesOrder: boolean;
	/** A series' page reads in series order (Sort > Series Order). */
	seriesPageOrder: boolean;

	setAuthorSeriesOrder: (on: boolean) => void;
	setSeriesPageOrder: (on: boolean) => void;
	setQuery: (query: string) => void;
	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
	setFilters: (filters: Partial<ViewFilters>) => void;
	applyShelf: (shelf: SmartShelf) => void;
	detachShelf: () => void;
	resetToAllBooks: () => void;
	clearMissingActiveShelf: (existingShelfIds: string[]) => void;
}

/** A stored list, or one value stored before lists. */
const stringList = (list: unknown, single: unknown): string[] =>
	Array.isArray(list)
		? list.filter((entry): entry is string => typeof entry === "string")
		: typeof single === "string"
			? [single]
			: [];

const SEQUENCES: readonly BookSequence[] = [
	"FirstInSeries",
	"InSeries",
	"Standalone",
];

const loadInitial = (): Pick<
	LibraryViewState,
	"query" | "sortOrder" | "hideRead" | "activeShelfId" | keyof ViewFilters
> => {
	const defaults = {
		query: "",
		sortOrder: "authorAz" as LibraryBookSortOrderKey,
		hideRead: false,
		activeShelfId: null as string | null,
		...NO_VIEW_FILTERS,
	};

	try {
		const stored = window.localStorage.getItem(PREFS_KEY);
		if (!stored) return defaults;
		// Older builds also persisted a `view` ("covers" | "list") key here;
		// unknown keys are ignored and dropped on the next persist().
		const parsed = JSON.parse(stored) as Partial<
			Record<keyof typeof defaults | "language" | "format", unknown>
		>;
		return {
			languages: stringList(parsed.languages, parsed.language),
			formats: stringList(parsed.formats, parsed.format),
			sequence: SEQUENCES.includes(parsed.sequence as BookSequence)
				? (parsed.sequence as BookSequence)
				: null,
			readState: parsed.readState === "Read" ? "Read" : null,
			query: typeof parsed.query === "string" ? parsed.query : defaults.query,
			sortOrder:
				typeof parsed.sortOrder === "string" &&
				parsed.sortOrder in LibraryBookSortOrder
					? (parsed.sortOrder as LibraryBookSortOrderKey)
					: defaults.sortOrder,
			hideRead:
				typeof parsed.hideRead === "boolean"
					? parsed.hideRead
					: defaults.hideRead,
			activeShelfId:
				typeof parsed.activeShelfId === "string" ||
				parsed.activeShelfId === null
					? parsed.activeShelfId
					: defaults.activeShelfId,
		};
	} catch (_e) {
		return defaults;
	}
};

const persist = (state: LibraryViewState) => {
	window.localStorage.setItem(
		PREFS_KEY,
		JSON.stringify({
			query: state.query,
			sortOrder: state.sortOrder,
			hideRead: state.hideRead,
			activeShelfId: state.activeShelfId,
			languages: state.languages,
			formats: state.formats,
			sequence: state.sequence,
			readState: state.readState,
		}),
	);
};

export const useLibraryView = create<LibraryViewState>((set, get) => ({
	...loadInitial(),
	authorSeriesOrder: true,
	seriesPageOrder: true,

	setAuthorSeriesOrder: (authorSeriesOrder) => set({ authorSeriesOrder }),
	setSeriesPageOrder: (seriesPageOrder) => set({ seriesPageOrder }),
	// On a shelf, a change edits what the page shows; the shelf stays open,
	// offering Update shelf and Revert, until the window leaves its place.
	setQuery: (query) => {
		set({ query });
		persist(get());
	},
	setSortOrder: (sortOrder) => {
		set({ sortOrder });
		persist(get());
	},
	setHideRead: (hideRead) => {
		set({ hideRead, ...(hideRead && { readState: null }) });
		persist(get());
	},
	setFilters: (filters) => {
		set({
			...filters,
			...(filters.readState === "Read" && { hideRead: false }),
		});
		persist(get());
	},
	// Selecting a shelf applies its filter here and navigates to "/". Shelf
	// identity intentionally stays out of the URL: the route remains clean and
	// activeShelfId is restored from localStorage on relaunch instead.
	applyShelf: (shelf) => {
		set({
			query: shelf.filter.query,
			sortOrder: shelf.filter.sortOrder,
			hideRead: shelf.filter.hideRead,
			languages: shelfLists(shelf.filter).languages,
			formats: shelfLists(shelf.filter).formats,
			sequence: shelf.filter.sequence ?? null,
			readState: shelf.filter.readState ?? null,
			activeShelfId: shelf.id,
		});
		persist(get());
	},
	// Keeps the filters but stops claiming a shelf: used when the window
	// leaves the shelf's place.
	detachShelf: () => {
		if (get().activeShelfId === null) return;
		set({ activeShelfId: null });
		persist(get());
	},
	resetToAllBooks: () => {
		set({
			query: "",
			hideRead: false,
			activeShelfId: null,
			...NO_VIEW_FILTERS,
		});
		persist(get());
	},
	// activeShelfId persists in localStorage while shelves live in settings.json;
	// if they desync (settings reset, sync, crash), detach the stale shelf id but
	// keep the filters — they stay visible in the toolbar, so nothing is hidden.
	clearMissingActiveShelf: (existingShelfIds) => {
		const { activeShelfId } = get();
		if (activeShelfId !== null && !existingShelfIds.includes(activeShelfId)) {
			set({ activeShelfId: null });
			persist(get());
		}
	},
}));
