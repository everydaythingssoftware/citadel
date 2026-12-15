import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { libraryShelves } from "@/lib/shelves";

/**
 * A shelf is its rules, plus the books added to it by hand, less the books
 * left out of it by hand. The two lists never share a book.
 */
export interface ShelfMembers {
	/** Books on the shelf whatever its rules say. */
	included: string[];
	/** Books never on the shelf. */
	excluded: string[];
}

export const NO_MEMBERS: ShelfMembers = { included: [], excluded: [] };

export const shelfMembers = (filter: SmartShelfFilter): ShelfMembers => ({
	included: filter.includedBookIds ?? [],
	excluded: filter.excludedBookIds ?? [],
});

export const hasMembers = (members: ShelfMembers): boolean =>
	members.included.length > 0 || members.excluded.length > 0;

/**
 * Whether the books added and left out by hand differ from `start` (as
 * edit mode began): Revert has those to put back. Order doesn't count.
 */
export const membersChanged = (
	start: ShelfMembers,
	now: ShelfMembers,
): boolean => {
	const same = (a: readonly string[], b: readonly string[]) => {
		const set = new Set(a);
		return set.size === new Set(b).size && b.every((id) => set.has(id));
	};
	return (
		!same(start.included, now.included) || !same(start.excluded, now.excluded)
	);
};

const without = (list: readonly string[], ids: readonly string[]) => {
	const drop = new Set(ids);
	return list.filter((id) => !drop.has(id));
};

const union = (list: readonly string[], ids: readonly string[]) => [
	...new Set([...list, ...ids]),
];

/**
 * The filter with these members. Book ids belong to one library, so a
 * shelf holding any is scoped to it, as one holding tag ids is.
 */
export const withMembers = (
	filter: SmartShelfFilter,
	members: ShelfMembers,
	libraryId: string | undefined,
): SmartShelfFilter => {
	const {
		includedBookIds: _included,
		excludedBookIds: _excluded,
		...rest
	} = filter;
	return {
		...rest,
		...(members.included.length > 0 && { includedBookIds: members.included }),
		...(members.excluded.length > 0 && { excludedBookIds: members.excluded }),
		...(hasMembers(members) &&
			rest.libraryId === undefined &&
			libraryId !== undefined && { libraryId }),
	};
};

/** Add to Shelf: on the shelf from now on, left out no longer. */
export const addBooks = (
	members: ShelfMembers,
	ids: readonly string[],
): ShelfMembers => ({
	included: union(members.included, ids),
	excluded: without(members.excluded, ids),
});

/**
 * Remove from Shelf: a book added by hand is added no longer, and one the
 * rules keep is left out. `matchesRules` says which books the rules keep;
 * a book not added by hand is on the shelf by its rules, so it is left out
 * without asking.
 */
export const removeBooks = (
	members: ShelfMembers,
	ids: readonly string[],
	matchesRules: (id: string) => boolean,
): ShelfMembers => {
	const included = new Set(members.included);
	const leftOut = ids.filter((id) => !included.has(id) || matchesRules(id));
	return {
		included: without(members.included, ids),
		excluded: union(members.excluded, leftOut),
	};
};

/**
 * Books dropped on the shelf's "Book is none of" chip: left out, whatever
 * the rules make of them, and added by hand no longer.
 */
export const leaveOut = (
	members: ShelfMembers,
	ids: readonly string[],
): ShelfMembers => ({
	included: without(members.included, ids),
	excluded: union(members.excluded, ids),
});

/** Undoes an addition by hand, from the shelf's "Book is any of" chip. */
export const unInclude = (members: ShelfMembers, id: string): ShelfMembers => ({
	...members,
	included: without(members.included, [id]),
});

/** Puts a book left out back, from the shelf's "Book is none of" chip. */
export const putBack = (members: ShelfMembers, id: string): ShelfMembers => ({
	...members,
	excluded: without(members.excluded, [id]),
});

/**
 * A member chip's operator changed: every book on one list moves to the
 * other ("is any of" to "is none of", or back), joining what is there.
 */
export const moveMembers = (
	members: ShelfMembers,
	from: keyof ShelfMembers,
): ShelfMembers =>
	from === "included"
		? { included: [], excluded: union(members.excluded, members.included) }
		: { included: union(members.included, members.excluded), excluded: [] };

/** The books of `ids` added to the shelf by hand. */
export const includedOf = (
	members: ShelfMembers,
	ids: readonly string[],
): string[] => ids.filter((id) => members.included.includes(id));

/**
 * Add to Shelf's list: the shelves of this library, in the sidebar's order,
 * so every list of shelves reads the same.
 */
export const shelvesToAddTo = (
	shelves: readonly SmartShelf[],
	libraryId: string | undefined,
): SmartShelf[] => libraryShelves(shelves, libraryId);
