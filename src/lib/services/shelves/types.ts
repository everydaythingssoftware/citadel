import type {
	BookShelfPlacement,
	LegacyShelf,
	LegacyShelfImportReport,
	LibraryIdChange,
	NewShelf,
	Shelf as ShelfDto,
	ShelfUpdate,
	ShelfSortOrder,
} from "@/bindings";
import { fromRules, toRules } from "@/lib/filter-expression";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { rulesFromShelfFilter, shelfFilterFromRules } from "@/lib/shelves";

export type {
	BookShelfPlacement,
	LegacyShelf,
	LegacyShelfImportReport,
	NewShelf,
	ShelfDto,
	ShelfSortOrder,
	ShelfUpdate,
};

export interface ShelfWrite {
	name: string;
	filter: SmartShelfFilter;
}

export interface Shelves {
	list(libraryId: string): Promise<SmartShelf[]>;
	ensureDefault(
		libraryId: string,
		shelf: ShelfWrite,
	): Promise<SmartShelf | null>;
	listForBook(libraryId: string, bookId: string): Promise<BookShelfPlacement[]>;
	create(libraryId: string, shelf: ShelfWrite): Promise<SmartShelf>;
	update(shelfId: string, shelf: ShelfWrite): Promise<SmartShelf>;
	rename(shelfId: string, name: string): Promise<SmartShelf>;
	delete(shelfId: string): Promise<void>;
	reorder(libraryId: string, orderedIds: string[]): Promise<void>;
	importLegacy(
		entries: readonly LegacyShelf[],
	): Promise<LegacyShelfImportReport>;
}

const rulesOf = (filter: SmartShelfFilter) =>
	filter.rules ?? rulesFromShelfFilter(filter);

export const smartShelfFromDto = (shelf: ShelfDto): SmartShelf => ({
	id: shelf.id,
	name: shelf.name,
	filter: shelfFilterFromRules(fromRules(shelf.rules), {
		query: shelf.query,
		sortOrder: shelf.sortOrder as LibraryBookSortOrderKey,
		hideRead: shelf.hideRead,
		includedBookIds: shelf.includeBookIds,
		excludedBookIds: shelf.excludeBookIds,
		libraryId: shelf.libraryId,
	}),
});

export const newShelfFromWrite = (shelf: ShelfWrite): NewShelf => ({
	name: shelf.name,
	rules: toRules(rulesOf(shelf.filter)),
	query: shelf.filter.query,
	sortOrder: shelf.filter.sortOrder as ShelfSortOrder,
	hideRead: shelf.filter.hideRead,
	includeBookIds: shelf.filter.includedBookIds ?? [],
	excludeBookIds: shelf.filter.excludedBookIds ?? [],
});

export const shelfUpdateFromWrite = (shelf: ShelfWrite): ShelfUpdate => {
	const { name, ...rest } = newShelfFromWrite(shelf);
	return { name, ...rest };
};

export const legacyShelvesFromSmart = (
	shelves: readonly SmartShelf[],
	libraryIdChanges: readonly LibraryIdChange[] = [],
): LegacyShelf[] => {
	const changed = new Map(
		libraryIdChanges.map(({ previousId, id }) => [previousId, id]),
	);
	return shelves.map((shelf) => {
		const { filter } = shelf;
		const libraryId =
			filter.libraryId === undefined
				? undefined
				: (changed.get(filter.libraryId) ?? filter.libraryId);
		return {
			id: shelf.id,
			name: shelf.name,
			libraryId: libraryId ?? null,
			rules: toRules(rulesOf(filter)),
			query: filter.query,
			sortOrder: filter.sortOrder as ShelfSortOrder,
			hideRead: filter.hideRead,
			includeBookIds: filter.includedBookIds ?? [],
			excludeBookIds: filter.excludedBookIds ?? [],
		};
	});
};
