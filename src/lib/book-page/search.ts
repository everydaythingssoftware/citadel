import { none, type Option, some } from "@/lib/option";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
} from "@/lib/platform/settings/types";
import type { SubjectIdLists } from "@/lib/shelves";
import {
	authorId,
	type BookPageMatch,
	bookPageMatch,
	integerId,
	type Place,
	type Subject,
	type SubjectKind,
} from "./place";

/**
 * The search params every book page shares: the viewer's custom filters.
 * Each list is all-of (two tags: books with both); `q`, `sort` and `unread`
 * override the page's base. A key is present only when it is set.
 */
export interface BookPageSearch {
	authors?: string[];
	series?: number[];
	tags?: number[];
	publishers?: number[];
	q?: string;
	sort?: LibraryBookSortOrderKey;
	unread?: boolean;
}

export interface BookPageBase {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
}

const SORT_ORDER_KEYS = {
	nameAz: true,
	nameZa: true,
	authorAz: true,
	authorZa: true,
	addedNewest: true,
	addedOldest: true,
} as const satisfies Record<LibraryBookSortOrderKey, true>;

const isSortOrder = (value: unknown): value is LibraryBookSortOrderKey =>
	typeof value === "string" && Object.hasOwn(SORT_ORDER_KEYS, value);

const idList = <TId>(
	value: unknown,
	readId: (entry: unknown) => Option<TId>,
): TId[] => [
	...new Set(
		(Array.isArray(value) ? value : [value]).flatMap((entry: unknown) => {
			const id = readId(entry);
			return id.isSome ? [id.value] : [];
		}),
	),
];

export const NO_IDS: SubjectIdLists = {
	authorIds: [],
	seriesIds: [],
	tagIds: [],
	publisherIds: [],
};

export const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

export const searchLists = (
	raw: Readonly<Record<string, unknown>>,
): SubjectIdLists => ({
	authorIds: idList(raw.authors, authorId),
	seriesIds: idList(raw.series, integerId),
	tagIds: idList(raw.tags, integerId),
	publisherIds: idList(raw.publishers, integerId),
});

const searchOf = (
	lists: SubjectIdLists,
	raw: Readonly<Record<string, unknown>>,
): BookPageSearch => ({
	...(lists.authorIds.length > 0 && { authors: lists.authorIds }),
	...(lists.seriesIds.length > 0 && { series: lists.seriesIds }),
	...(lists.tagIds.length > 0 && { tags: lists.tagIds }),
	...(lists.publisherIds.length > 0 && { publishers: lists.publisherIds }),
	...(typeof raw.q === "string" && { q: raw.q }),
	...(isSortOrder(raw.sort) && { sort: raw.sort }),
	...(typeof raw.unread === "boolean" && { unread: raw.unread }),
});

/**
 * Reads an untyped search object into a clean `BookPageSearch`: unknown
 * keys, invalid values and empty lists are dropped, duplicates removed, and
 * bare values become single-item lists. Empty `q` is preserved to override a
 * shelf's saved search text.
 */
export const parseBookPageSearch = (search: unknown): BookPageSearch => {
	const raw = recordOf(search);
	return searchOf(searchLists(raw), raw);
};

export const listsWith = (
	lists: SubjectIdLists,
	subject: Subject,
): SubjectIdLists => {
	switch (subject.kind) {
		case "author":
			return lists.authorIds.includes(subject.id)
				? lists
				: { ...lists, authorIds: [...lists.authorIds, subject.id] };
		case "series":
			return lists.seriesIds.includes(subject.id)
				? lists
				: { ...lists, seriesIds: [...lists.seriesIds, subject.id] };
		case "tag":
			return lists.tagIds.includes(subject.id)
				? lists
				: { ...lists, tagIds: [...lists.tagIds, subject.id] };
		case "publisher":
			return lists.publisherIds.includes(subject.id)
				? lists
				: { ...lists, publisherIds: [...lists.publisherIds, subject.id] };
	}
};

export const listsWithout = (
	lists: SubjectIdLists,
	subject: Subject,
): SubjectIdLists => {
	switch (subject.kind) {
		case "author":
			return {
				...lists,
				authorIds: lists.authorIds.filter((id) => id !== subject.id),
			};
		case "series":
			return {
				...lists,
				seriesIds: lists.seriesIds.filter((id) => id !== subject.id),
			};
		case "tag":
			return {
				...lists,
				tagIds: lists.tagIds.filter((id) => id !== subject.id),
			};
		case "publisher":
			return {
				...lists,
				publisherIds: lists.publisherIds.filter((id) => id !== subject.id),
			};
	}
};

export const subjectsOf = (lists: SubjectIdLists): Subject[] => [
	...lists.authorIds.map((id) => ({ kind: "author" as const, id })),
	...lists.seriesIds.map((id) => ({ kind: "series" as const, id })),
	...lists.tagIds.map((id) => ({ kind: "tag" as const, id })),
	...lists.publisherIds.map((id) => ({ kind: "publisher" as const, id })),
];

export const unionOf = (
	first: SubjectIdLists,
	second: SubjectIdLists,
): SubjectIdLists => subjectsOf(second).reduce(listsWith, first);

export const differenceOf = (
	lists: SubjectIdLists,
	removed: SubjectIdLists,
): SubjectIdLists => subjectsOf(removed).reduce(listsWithout, lists);

/** Whether any author, series, tag or publisher is in the lists. */
export const hasSubjectIds = (lists: SubjectIdLists): boolean =>
	subjectsOf(lists).length > 0;

/** The search with `text` in the field; no `q` when that is the base's text. */
export const withQuery = (
	search: BookPageSearch,
	text: string,
	base: BookPageBase,
): BookPageSearch => {
	const { q: _q, ...rest } = parseBookPageSearch(search);
	return text === base.query ? rest : parseBookPageSearch({ ...rest, q: text });
};

/** The search without one custom id; its other ids stay. */
export const withoutCustomId = (
	search: BookPageSearch,
	subject: Subject,
): BookPageSearch => {
	const raw = recordOf(search);
	return searchOf(listsWithout(searchLists(raw), subject), raw);
};

/** The search without any custom id; `q`, `sort` and `unread` stay. */
export const withoutCustomIds = (search: BookPageSearch): BookPageSearch =>
	searchOf(NO_IDS, recordOf(search));

/** Whether two searches say the same thing. */
export const sameSearch = (
	first: BookPageSearch,
	second: BookPageSearch,
): boolean =>
	JSON.stringify(parseBookPageSearch(first)) ===
	JSON.stringify(parseBookPageSearch(second));

interface FilterChange<TValue> {
	search: BookPageSearch;
	preference: Option<TValue>;
}

/**
 * Choosing a sort order. A shelf's page keeps it in the search over its
 * saved sort; every other page stores the preference and drops any override.
 */
export const sortOrderChange = (
	search: BookPageSearch,
	sortOrder: LibraryBookSortOrderKey,
	base: BookPageBase,
	onShelf: boolean,
): FilterChange<LibraryBookSortOrderKey> => {
	const { sort: _sort, ...without } = parseBookPageSearch(search);
	if (!onShelf) return { search: without, preference: some(sortOrder) };
	return {
		search:
			sortOrder === base.sortOrder
				? without
				: parseBookPageSearch({ ...without, sort: sortOrder }),
		preference: none(),
	};
};

/** Turning unread-only on or off, by the same rule as `sortOrderChange`. */
export const hideReadChange = (
	search: BookPageSearch,
	hideRead: boolean,
	base: BookPageBase,
	onShelf: boolean,
): FilterChange<boolean> => {
	const { unread: _unread, ...without } = parseBookPageSearch(search);
	if (!onShelf) return { search: without, preference: some(hideRead) };
	return {
		search:
			hideRead === base.hideRead
				? without
				: parseBookPageSearch({ ...without, unread: hideRead }),
		preference: none(),
	};
};

type AfterLibrarySwitch =
	| { kind: "stay" }
	| { kind: "subjectList"; subject: SubjectKind }
	| { kind: "allBooks" }
	| { kind: "search"; search: BookPageSearch };

/** What a library switch does to a book page, as ids are library-local. */
export const afterLibrarySwitch = (
	place: Place,
	shelf: SmartShelf | undefined,
	search: BookPageSearch,
): AfterLibrarySwitch => {
	if (place.kind !== "allBooks" && place.kind !== "shelf")
		return { kind: "subjectList", subject: place.kind };
	if (place.kind === "shelf" && shelf?.filter.libraryId !== undefined)
		return { kind: "allBooks" };
	const cleared = withoutCustomIds(search);
	return sameSearch(cleared, search)
		? { kind: "stay" }
		: { kind: "search", search: cleared };
};

/** The page the window is showing, as far as the book pages go. */
export interface ShowingPage {
	bookPage: BookPageMatch;
	search: BookPageSearch;
}

const NO_SEARCH: BookPageSearch = {};

/** Reads the router's innermost match as a book page with its parsed search. */
export const showingPageOf = (
	match:
		| {
				routeId: string;
				params: Readonly<Record<string, unknown>>;
				search: unknown;
		  }
		| undefined,
): ShowingPage => {
	const bookPage: BookPageMatch =
		match === undefined
			? { kind: "none" }
			: bookPageMatch(match.routeId, match.params);
	return {
		bookPage,
		search:
			match === undefined || bookPage.kind === "none"
				? NO_SEARCH
				: parseBookPageSearch(match.search),
	};
};
