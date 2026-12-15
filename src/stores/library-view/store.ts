import { create } from "zustand";
import type { BookSequence, ReadState } from "@/bindings";
import {
	type FilterExpression,
	stateFromExpression,
} from "@/lib/filter-expression";
import {
	isViewListField,
	shelfLists,
	type ViewListField,
	viewAnyOf,
} from "@/lib/shelves";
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
export type LibraryBookView = "grid" | "list";

/** Filters set from the find row's chips and the Filter popover. */
export interface ViewFilters {
	/** Calibre language codes, e.g. `fra`; a book must have each. */
	languages: string[];
	/** File formats, e.g. `EPUB`; a book must have each. */
	formats: string[];
	/** Languages and formats a book must have none of. */
	excludedLanguages: string[];
	excludedFormats: string[];
	/** Of languages and formats, those whose values combine by any. */
	anyOf: ViewListField[];
	/** Of languages and formats, those where None is on ("is None"). */
	emptyFields: ViewListField[];
	/** Of languages and formats, those where None is left out. */
	excludedEmptyFields: ViewListField[];
	sequence: BookSequence | null;
	/** Read only; Unread is `hideRead`, which shelves and the menu share. */
	readState: ReadState | null;
	/**
	 * A non-flat expression (top-level any or a group) for the open view,
	 * when it has one; flat filters stay in the fields above.
	 */
	rules: FilterExpression | null;
}

export type { ViewListField };

export const NO_VIEW_FILTERS: ViewFilters = {
	languages: [],
	formats: [],
	excludedLanguages: [],
	excludedFormats: [],
	anyOf: [],
	emptyFields: [],
	excludedEmptyFields: [],
	sequence: null,
	readState: null,
	rules: null,
};

export interface LibraryViewState extends ViewFilters {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	view: LibraryBookView;
	activeShelfId: string | null;
	/** An author's page shelves their books by series (Sort > Series Order). */
	authorSeriesOrder: boolean;
	/** A series' page reads in series order (Sort > Series Order). */
	seriesPageOrder: boolean;
	/**
	 * Books dropped on the page's "Book is none of" chip, off a shelf: a
	 * filter for now, like the others, but not kept across launches.
	 */
	leftOutBooks: readonly string[];

	setAuthorSeriesOrder: (on: boolean) => void;
	setSeriesPageOrder: (on: boolean) => void;
	setQuery: (query: string) => void;
	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
	setFilters: (filters: Partial<ViewFilters>) => void;
	setView: (view: LibraryBookView) => void;
	setLeftOutBooks: (ids: readonly string[]) => void;
	applyShelf: (shelf: SmartShelf) => void;
	/** Keeps legacy store readers in step with the shelf route's path. */
	setActiveShelfId: (shelfId: string | null) => void;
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
	| "query"
	| "sortOrder"
	| "hideRead"
	| "view"
	| "activeShelfId"
	| keyof ViewFilters
> => {
	const defaults = {
		query: "",
		sortOrder: "authorAz" as LibraryBookSortOrderKey,
		hideRead: false,
		view: "grid" as LibraryBookView,
		activeShelfId: null as string | null,
		...NO_VIEW_FILTERS,
	};

	try {
		const stored = window.localStorage.getItem(PREFS_KEY);
		if (!stored) return defaults;
		const parsed = JSON.parse(stored) as Partial<
			Record<keyof typeof defaults | "language" | "format", unknown>
		>;
		const languages = stringList(parsed.languages, parsed.language);
		const formats = stringList(parsed.formats, parsed.format);
		const emptyFields = stringList(parsed.emptyFields, null).filter(
			isViewListField,
		);
		return {
			languages,
			formats,
			excludedLanguages: stringList(parsed.excludedLanguages, null),
			excludedFormats: stringList(parsed.excludedFormats, null),
			emptyFields,
			excludedEmptyFields: stringList(parsed.excludedEmptyFields, null).filter(
				(field): field is ViewListField =>
					isViewListField(field) && !emptyFields.includes(field),
			),
			anyOf: viewAnyOf(stringList(parsed.anyOf, null).filter(isViewListField), {
				languages,
				formats,
				emptyFields,
			}),
			sequence: SEQUENCES.includes(parsed.sequence as BookSequence)
				? (parsed.sequence as BookSequence)
				: null,
			readState: parsed.readState === "Read" ? "Read" : null,
			rules: null,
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
			view: parsed.view === "list" ? "list" : defaults.view,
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
			view: state.view,
			activeShelfId: state.activeShelfId,
			languages: state.languages,
			formats: state.formats,
			excludedLanguages: state.excludedLanguages,
			excludedFormats: state.excludedFormats,
			anyOf: state.anyOf,
			emptyFields: state.emptyFields,
			excludedEmptyFields: state.excludedEmptyFields,
			sequence: state.sequence,
			readState: state.readState,
		}),
	);
};

export const useLibraryView = create<LibraryViewState>((set, get) => ({
	...loadInitial(),
	authorSeriesOrder: true,
	seriesPageOrder: true,
	leftOutBooks: [],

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
		// Any of means something only with two values or more.
		const { anyOf, languages, formats, emptyFields } = get();
		set({ anyOf: viewAnyOf(anyOf, { languages, formats, emptyFields }) });
		persist(get());
	},
	setView: (view) => {
		set({ view });
		persist(get());
	},
	setLeftOutBooks: (leftOutBooks) => set({ leftOutBooks }),
	// Selecting a shelf applies its filter here and navigates to "/". Shelf
	// identity intentionally stays out of the URL: the route remains clean and
	// activeShelfId is restored from localStorage on relaunch instead.
	applyShelf: (shelf) => {
		const lists = shelfLists(shelf.filter);
		set({
			query: shelf.filter.query,
			sortOrder: shelf.filter.sortOrder,
			hideRead: shelf.filter.hideRead,
			languages: lists.languages,
			formats: lists.formats,
			excludedLanguages: lists.excludedLanguages,
			excludedFormats: lists.excludedFormats,
			emptyFields: lists.emptyFields,
			excludedEmptyFields: lists.excludedEmptyFields,
			anyOf: viewAnyOf(shelf.filter.anyOf ?? [], lists),
			sequence: shelf.filter.sequence ?? null,
			readState: shelf.filter.readState ?? null,
			rules: (() => {
				if (shelf.filter.rules === undefined) return null;
				const rules = shelf.filter.rules;
				return stateFromExpression(rules) === null ? rules : null;
			})(),
			activeShelfId: shelf.id,
			leftOutBooks: [],
		});
		persist(get());
	},
	setActiveShelfId: (activeShelfId) => {
		if (get().activeShelfId === activeShelfId) return;
		set({ activeShelfId });
		persist(get());
	},
	// Keeps the filters but stops claiming a shelf: used when the window
	// leaves the shelf's place.
	detachShelf: () => {
		if (get().activeShelfId === null) return;
		set({ activeShelfId: null, rules: null });
		persist(get());
	},
	resetToAllBooks: () => {
		set({
			query: "",
			hideRead: false,
			activeShelfId: null,
			leftOutBooks: [],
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
