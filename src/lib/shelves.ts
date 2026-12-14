import type { SmartShelfFilter } from "@/lib/platform/settings/types";

/** Whether a shelf belongs in this library; shelves without ids are global. */
export const shelfInLibrary = (
	filter: SmartShelfFilter,
	libraryId: string | undefined,
): boolean => filter.libraryId === undefined || filter.libraryId === libraryId;

/** The authors, series, tags and publishers a book must have, every one. */
export interface SubjectIdLists {
	authorIds: string[];
	seriesIds: number[];
	tagIds: number[];
	publisherIds: number[];
}

const folded = <TId>(
	list: TId[] | undefined,
	single: TId | undefined,
): TId[] => [
	...new Set([...(list ?? []), ...(single === undefined ? [] : [single])]),
];

/**
 * A shelf's saved id lists, without duplicates. A shelf saved before lists
 * held one of each; that value is folded into its list.
 */
export const shelfLists = (filter: SmartShelfFilter): SubjectIdLists => ({
	authorIds: folded(filter.authorIds, filter.authorId),
	seriesIds: folded(filter.seriesIds, filter.seriesId),
	tagIds: folded(filter.tagIds, filter.tagId),
	publisherIds: folded(filter.publisherIds, filter.publisherId),
});

/** What a book page shows, as far as a shelf saves it. */
export interface ShelfContents extends SubjectIdLists {
	query: string;
	sortOrder: SmartShelfFilter["sortOrder"];
	hideRead: boolean;
}

/**
 * The filter to store for a shelf showing `contents`: lists only, never the
 * single-id fields, and no empty list. Ids are library-local, so a shelf
 * with any is scoped to `libraryId`; one without is global.
 */
export const shelfFilterOf = (
	contents: ShelfContents,
	libraryId: string | undefined,
): SmartShelfFilter => {
	const authorIds = [...new Set(contents.authorIds)];
	const seriesIds = [...new Set(contents.seriesIds)];
	const tagIds = [...new Set(contents.tagIds)];
	const publisherIds = [...new Set(contents.publisherIds)];
	const hasIds =
		authorIds.length + seriesIds.length + tagIds.length + publisherIds.length >
		0;
	return {
		query: contents.query,
		sortOrder: contents.sortOrder,
		hideRead: contents.hideRead,
		...(authorIds.length > 0 && { authorIds }),
		...(seriesIds.length > 0 && { seriesIds }),
		...(tagIds.length > 0 && { tagIds }),
		...(publisherIds.length > 0 && { publisherIds }),
		...(hasIds && libraryId !== undefined && { libraryId }),
	};
};
