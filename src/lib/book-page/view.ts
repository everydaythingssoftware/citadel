import { none, type Option, some } from "@/lib/option";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	type SubjectIdLists,
	shelfFilterOf,
	shelfInLibrary,
	shelfLists,
} from "@/lib/shelves";
import type { Place } from "./place";
import {
	type BookPageBase,
	type BookPageSearch,
	differenceOf,
	listsWith,
	NO_IDS,
	parseBookPageSearch,
	recordOf,
	searchLists,
	unionOf,
} from "./search";

interface BookPagePrefs {
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
}

const bookPageBase = (
	place: Place,
	shelf: Option<SmartShelf>,
	prefs: BookPagePrefs,
): BookPageBase =>
	place.kind === "shelf" && shelf.isSome
		? {
				query: shelf.value.filter.query,
				sortOrder: shelf.value.filter.sortOrder,
				hideRead: shelf.value.filter.hideRead,
			}
		: { query: "", sortOrder: prefs.sortOrder, hideRead: prefs.hideRead };

/** The shelf a place names, if it exists and belongs in this library. */
export const shelfForPlace = (
	place: Place,
	shelves: readonly SmartShelf[],
	libraryId: string | undefined,
): Option<SmartShelf> => {
	if (place.kind !== "shelf") return none();
	const shelf = shelves.find(
		(candidate) =>
			candidate.id === place.id && shelfInLibrary(candidate.filter, libraryId),
	);
	return shelf === undefined ? none() : some(shelf);
};

/** Everything a book page shows: effective query, sort, unread, and id lists. */
export interface BookPageView extends SubjectIdLists {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	base: BookPageBase;
	builtIn: SubjectIdLists;
	custom: SubjectIdLists;
	customised: boolean;
}

interface BookPageViewInput {
	place: Place;
	search: BookPageSearch;
	shelf: Option<SmartShelf>;
	prefs: BookPagePrefs;
}

const builtInLists = (
	place: Place,
	shelf: Option<SmartShelf>,
): SubjectIdLists => {
	switch (place.kind) {
		case "allBooks":
			return NO_IDS;
		case "shelf":
			return shelf.isSome ? shelfLists(shelf.value.filter) : NO_IDS;
		default:
			return listsWith(NO_IDS, place);
	}
};

/** The effective view of a book page: search over base, built-in united with custom. */
export const bookPageView = ({
	place,
	search,
	shelf,
	prefs,
}: BookPageViewInput): BookPageView => {
	const raw = recordOf(search);
	const clean = parseBookPageSearch(raw);
	const base = bookPageBase(place, shelf, prefs);
	const builtIn = builtInLists(place, shelf);
	const custom = differenceOf(searchLists(raw), builtIn);
	return {
		query: clean.q ?? base.query,
		sortOrder: clean.sort ?? base.sortOrder,
		hideRead: clean.unread ?? base.hideRead,
		...unionOf(builtIn, custom),
		base,
		builtIn,
		custom,
		customised:
			place.kind === "shelf" && shelf.isSome && Object.keys(clean).length > 0,
	};
};

const REWRITTEN_SHELF_FIELDS: ReadonlySet<string> = new Set<
	keyof SmartShelfFilter
>([
	"query",
	"sortOrder",
	"hideRead",
	"authorIds",
	"seriesIds",
	"tagIds",
	"publisherIds",
	"authorId",
	"seriesId",
	"tagId",
	"publisherId",
	"libraryId",
]);

const fieldsKeptAsSaved = (filter: SmartShelfFilter): object =>
	Object.fromEntries(
		Object.entries(filter).filter(([key]) => !REWRITTEN_SHELF_FIELDS.has(key)),
	);

/** A shelf's filter merged with a search, preserving unknown saved fields. */
export const mergedShelfFilter = (
	filter: SmartShelfFilter,
	search: BookPageSearch,
	libraryId: string | undefined,
): SmartShelfFilter => {
	const raw = recordOf(search);
	const clean = parseBookPageSearch(raw);
	return {
		...fieldsKeptAsSaved(filter),
		...shelfFilterOf(
			{
				query: clean.q ?? filter.query,
				sortOrder: clean.sort ?? filter.sortOrder,
				hideRead: clean.unread ?? filter.hideRead,
				...unionOf(shelfLists(filter), searchLists(raw)),
			},
			libraryId ?? filter.libraryId,
		),
	};
};
