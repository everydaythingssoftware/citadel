/**
 * The model of a book page: the six pages that show the books grid (All
 * Books, one author's, series', tag's or publisher's books, and a shelf).
 * The path gives the page's place and with it its built-in filters; the
 * search params hold what the viewer added. Everything here is plain
 * data-in/data-out; the router, the stores and React stay outside.
 */

import type {
	GoDestination,
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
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

/**
 * An author, series, tag or publisher: what a subject page is about, and
 * what one id filter names. Author ids are strings, as in `LibraryAuthor`.
 */
export type Subject =
	| { kind: "author"; id: string }
	| { kind: "series"; id: number }
	| { kind: "tag"; id: number }
	| { kind: "publisher"; id: number };

export type SubjectKind = Subject["kind"];

/** What a book page is about. It comes from the path, never the search. */
export type Place =
	| { kind: "allBooks" }
	| Subject
	| { kind: "shelf"; id: string };

/** The router's id for each book page's route, by the kind of its place. */
export const BOOK_PAGE_ROUTE_ID = {
	allBooks: "/",
	author: "/authors/$authorId",
	series: "/series/$seriesId",
	tag: "/tags/$tagId",
	publisher: "/publishers/$publisherId",
	shelf: "/shelves/$shelfId",
} as const satisfies Record<Place["kind"], string>;

/**
 * What the router's match is: not a book page (`none`), a book page with
 * its place (`page`), or a subject page whose id segment is not an id
 * (`invalid`), which shows as "not found".
 */
export type BookPageMatch =
	| { kind: "none" }
	| { kind: "page"; place: Place }
	| { kind: "invalid"; subject: SubjectKind };

// Library ids are positive SQLite row ids that the backend reads as i32; a
// value outside that fails the whole book query instead of matching nothing.
const MAX_ID = 2_147_483_647;
const ID_PATTERN = /^[1-9]\d*$/;

const integerId = (value: unknown): Option<number> => {
	const id =
		typeof value === "string" && ID_PATTERN.test(value) ? Number(value) : value;
	return typeof id === "number" &&
		Number.isInteger(id) &&
		id >= 1 &&
		id <= MAX_ID
		? some(id)
		: none();
};

const authorId = (value: unknown): Option<string> => {
	const id = integerId(value);
	return id.isSome ? some(String(id.value)) : none();
};

const subjectOf = (kind: SubjectKind, rawId: unknown): Option<Subject> => {
	if (kind === "author") {
		const id = authorId(rawId);
		return id.isSome ? some({ kind, id: id.value }) : none();
	}
	const id = integerId(rawId);
	return id.isSome ? some({ kind, id: id.value }) : none();
};

const SUBJECT_PARAM = {
	author: "authorId",
	series: "seriesId",
	tag: "tagId",
	publisher: "publisherId",
} as const satisfies Record<SubjectKind, string>;

const SUBJECT_KINDS = [
	"author",
	"series",
	"tag",
	"publisher",
] as const satisfies readonly SubjectKind[];

/**
 * Reads the router's current match (its route id and raw params) into a
 * book page. A subject id must be written the way links write it: `007`
 * and `1.5` are not ids. Any shelf id is a place; whether that shelf
 * exists is `shelfForPlace`'s question.
 */
export const bookPageMatch = (
	routeId: string,
	params: Readonly<Record<string, unknown>>,
): BookPageMatch => {
	if (routeId === BOOK_PAGE_ROUTE_ID.allBooks)
		return { kind: "page", place: { kind: "allBooks" } };
	if (routeId === BOOK_PAGE_ROUTE_ID.shelf) {
		const { shelfId } = params;
		return {
			kind: "page",
			place: { kind: "shelf", id: typeof shelfId === "string" ? shelfId : "" },
		};
	}
	const subject = SUBJECT_KINDS.find(
		(kind) => BOOK_PAGE_ROUTE_ID[kind] === routeId,
	);
	if (subject === undefined) return { kind: "none" };
	const rawId = params[SUBJECT_PARAM[subject]];
	const place =
		typeof rawId === "string" ? subjectOf(subject, rawId) : none<Subject>();
	return place.isSome
		? { kind: "page", place: place.value }
		: { kind: "invalid", subject };
};

/** A place's page as a router link: spread into `<Link>` or `navigate`. */
export type PlaceLink =
	| { to: typeof BOOK_PAGE_ROUTE_ID.allBooks }
	| { to: typeof BOOK_PAGE_ROUTE_ID.author; params: { authorId: string } }
	| { to: typeof BOOK_PAGE_ROUTE_ID.series; params: { seriesId: string } }
	| { to: typeof BOOK_PAGE_ROUTE_ID.tag; params: { tagId: string } }
	| {
			to: typeof BOOK_PAGE_ROUTE_ID.publisher;
			params: { publisherId: string };
	  }
	| { to: typeof BOOK_PAGE_ROUTE_ID.shelf; params: { shelfId: string } };

/** The link to a place's page, without search params. */
export const placeLink = (place: Place): PlaceLink => {
	switch (place.kind) {
		case "allBooks":
			return { to: BOOK_PAGE_ROUTE_ID.allBooks };
		case "author":
			return {
				to: BOOK_PAGE_ROUTE_ID.author,
				params: { authorId: place.id },
			};
		case "series":
			return {
				to: BOOK_PAGE_ROUTE_ID.series,
				params: { seriesId: String(place.id) },
			};
		case "tag":
			return {
				to: BOOK_PAGE_ROUTE_ID.tag,
				params: { tagId: String(place.id) },
			};
		case "publisher":
			return {
				to: BOOK_PAGE_ROUTE_ID.publisher,
				params: { publisherId: String(place.id) },
			};
		case "shelf":
			return { to: BOOK_PAGE_ROUTE_ID.shelf, params: { shelfId: place.id } };
	}
};

const SUBJECT_LIST = {
	author: { destination: "authors", to: "/authors" },
	series: { destination: "series", to: "/series" },
	tag: { destination: "tags", to: "/tags" },
	publisher: { destination: "publishers", to: "/publishers" },
} as const satisfies Record<
	SubjectKind,
	{ destination: GoDestination; to: string }
>;

/** The link to a subject kind's list page: `/authors` for an author. */
export interface SubjectListLink {
	to: (typeof SUBJECT_LIST)[SubjectKind]["to"];
}

/**
 * The list page a subject's page sits under, where "not found" and a
 * library switch lead.
 */
export const subjectListLink = (kind: SubjectKind): SubjectListLink => ({
	to: SUBJECT_LIST[kind].to,
});

/**
 * A place's own pathname (`/authors/12`), by which its page recognises its
 * history entry.
 */
export const placePathname = (place: Place): string => {
	switch (place.kind) {
		case "allBooks":
			return "/";
		case "shelf":
			return `/shelves/${encodeURIComponent(place.id)}`;
		default:
			return `${SUBJECT_LIST[place.kind].to}/${place.id}`;
	}
};

/** The sidebar item a page lights: a Go destination or a shelf's row. */
export type PlaceSidebarItem =
	| { kind: "route"; id: GoDestination }
	| { kind: "shelf"; id: string };

/** The sidebar item a place lights; a subject lights its list's item. */
export const placeSidebarItem = (place: Place): PlaceSidebarItem => {
	switch (place.kind) {
		case "allBooks":
			return { kind: "route", id: "allBooks" };
		case "shelf":
			return { kind: "shelf", id: place.id };
		default:
			return { kind: "route", id: SUBJECT_LIST[place.kind].destination };
	}
};

/**
 * The sidebar item the router's match lights, a subject page with a bad id
 * included; nothing when the match is not a book page.
 */
export const bookPageSidebarItem = (
	match: BookPageMatch,
): Option<PlaceSidebarItem> => {
	switch (match.kind) {
		case "none":
			return none();
		case "page":
			return some(placeSidebarItem(match.place));
		case "invalid":
			return some({
				kind: "route",
				id: SUBJECT_LIST[match.subject].destination,
			});
	}
};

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

const NO_IDS: SubjectIdLists = {
	authorIds: [],
	seriesIds: [],
	tagIds: [],
	publisherIds: [],
};

const searchLists = (
	raw: Readonly<Record<string, unknown>>,
): SubjectIdLists => ({
	authorIds: idList(raw.authors, authorId),
	seriesIds: idList(raw.series, integerId),
	tagIds: idList(raw.tags, integerId),
	publisherIds: idList(raw.publishers, integerId),
});

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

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
 * keys, invalid values and empty lists are dropped, duplicates removed, a
 * numeric author id becomes a string and a numeric string an integer id. A
 * bare value stands for a list of one. `q` is kept even when empty: on a
 * shelf saved with text it means "no text".
 */
export const parseBookPageSearch = (search: unknown): BookPageSearch => {
	const raw = recordOf(search);
	return searchOf(searchLists(raw), raw);
};

const listsWith = (lists: SubjectIdLists, subject: Subject): SubjectIdLists => {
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

const listsWithout = (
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

const listsHave = (lists: SubjectIdLists, subject: Subject): boolean =>
	listsWith(lists, subject) === lists;

const subjectsOf = (lists: SubjectIdLists): Subject[] => [
	...lists.authorIds.map((id) => ({ kind: "author" as const, id })),
	...lists.seriesIds.map((id) => ({ kind: "series" as const, id })),
	...lists.tagIds.map((id) => ({ kind: "tag" as const, id })),
	...lists.publisherIds.map((id) => ({ kind: "publisher" as const, id })),
];

const unionOf = (
	first: SubjectIdLists,
	second: SubjectIdLists,
): SubjectIdLists => subjectsOf(second).reduce(listsWith, first);

const differenceOf = (
	lists: SubjectIdLists,
	removed: SubjectIdLists,
): SubjectIdLists => subjectsOf(removed).reduce(listsWithout, lists);

/** The store's persisted sort and unread-only preferences. */
export interface BookPagePrefs {
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
}

/** What a page shows before the search overrides it. */
export interface BookPageBase {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
}

/**
 * A shelf's saved text, sort and unread-only on its page; elsewhere no
 * text and the preferences.
 */
export const bookPageBase = (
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

/**
 * The shelf a place names, if it exists and belongs in this library; none
 * for every other place, a missing shelf, or one scoped to another library.
 */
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

/**
 * Everything a book page shows: `query`, `sortOrder`, `hideRead` and the
 * four id lists are the effective values the book query takes.
 */
export interface BookPageView extends SubjectIdLists {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	/** What `query`, `sortOrder` and `hideRead` are without the search. */
	base: BookPageBase;
	/** Ids fixed by the place: the subject, or the shelf's saved lists. */
	builtIn: SubjectIdLists;
	/** Ids the search adds; one that repeats a built-in id is not listed. */
	custom: SubjectIdLists;
	/** A shelf's page whose search has any param: there is something to save. */
	customised: boolean;
}

export interface BookPageViewInput {
	place: Place;
	search: BookPageSearch;
	/** The place's shelf (`shelfForPlace`); ignored on other pages. */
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

/**
 * The effective view of a book page: the search over the page's base, and
 * the built-in ids united with the custom ones.
 */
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

/** The search with `text` in the field; no `q` when that is the base's text. */
export const withQuery = (
	search: BookPageSearch,
	text: string,
	base: BookPageBase,
): BookPageSearch => {
	const { q: _q, ...rest } = parseBookPageSearch(search);
	return text === base.query ? rest : parseBookPageSearch({ ...rest, q: text });
};

/** The search sorted by `sortOrder`; no `sort` when that is the base's. */
export const withSortOrder = (
	search: BookPageSearch,
	sortOrder: LibraryBookSortOrderKey,
	base: BookPageBase,
): BookPageSearch =>
	sortOrder === base.sortOrder
		? withoutSortOrder(search)
		: parseBookPageSearch({ ...search, sort: sortOrder });

/** The search without a sort override. */
export const withoutSortOrder = (search: BookPageSearch): BookPageSearch => {
	const { sort: _sort, ...rest } = parseBookPageSearch(search);
	return rest;
};

/** The search with unread-only on or off; no `unread` when that is the base's. */
export const withHideRead = (
	search: BookPageSearch,
	hideRead: boolean,
	base: BookPageBase,
): BookPageSearch =>
	hideRead === base.hideRead
		? withoutHideRead(search)
		: parseBookPageSearch({ ...search, unread: hideRead });

/** The search without an unread-only override. */
export const withoutHideRead = (search: BookPageSearch): BookPageSearch => {
	const { unread: _unread, ...rest } = parseBookPageSearch(search);
	return rest;
};

/**
 * The search with one more custom id, last in its list. Unchanged if the
 * page already has it, built in (pass the view's `builtIn`) or custom.
 */
export const withCustomId = (
	search: BookPageSearch,
	subject: Subject,
	builtIn: SubjectIdLists,
): BookPageSearch => {
	const raw = recordOf(search);
	const lists = searchLists(raw);
	return searchOf(
		listsHave(builtIn, subject) ? lists : listsWith(lists, subject),
		raw,
	);
};

/** The search without one custom id; its other ids stay. */
export const withoutCustomId = (
	search: BookPageSearch,
	subject: Subject,
): BookPageSearch => {
	const raw = recordOf(search);
	return searchOf(listsWithout(searchLists(raw), subject), raw);
};

/**
 * The search without any custom id: what a library switch leaves, as ids
 * are library-local. `q`, `sort` and `unread` stay; `{}` clears those too.
 */
export const withoutCustomIds = (search: BookPageSearch): BookPageSearch =>
	searchOf(NO_IDS, recordOf(search));

/**
 * The library's lists, for the names of ids. `null` is a list not loaded
 * yet: tags and publishers load on demand, authors and series with the
 * library.
 */
export interface SubjectNames {
	authors: readonly LibraryAuthor[] | null;
	series: readonly LibrarySeries[] | null;
	tags: readonly LibraryTag[] | null;
	publishers: readonly LibraryPublisher[] | null;
}

type SubjectName =
	| { kind: "named"; name: string }
	| { kind: "pending" }
	| { kind: "missing" };

const nameIn = <TId>(
	list: readonly { id: TId; name: string }[] | null,
	id: TId,
): SubjectName => {
	if (list === null) return { kind: "pending" };
	const entry = list.find((candidate) => candidate.id === id);
	return entry === undefined
		? { kind: "missing" }
		: { kind: "named", name: entry.name };
};

const subjectName = (subject: Subject, names: SubjectNames): SubjectName => {
	switch (subject.kind) {
		case "author":
			return nameIn(names.authors, subject.id);
		case "series":
			return nameIn(names.series, subject.id);
		case "tag":
			return nameIn(names.tags, subject.id);
		case "publisher":
			return nameIn(names.publishers, subject.id);
	}
};

/**
 * One token of the search field: an id filter other than the page's own
 * subject. A custom one can be removed; a shelf's built-in one is fixed.
 */
export type BookPageToken = Subject & {
	/** Unique among the page's tokens, and the same once a shelf saves it. */
	key: string;
	label: string;
	/** The hover text. */
	title: string;
	removable: boolean;
};

const TOKEN_TEXT = {
	author: {
		label: "Author",
		custom: "Showing only books by this author",
		builtIn: "This shelf shows only books by this author",
	},
	series: {
		label: "Series",
		custom: "Books are sorted in series order while this filter is active",
		builtIn: "This shelf shows only books in this series, in series order",
	},
	tag: {
		label: "Tag",
		custom: "Showing only books with this tag",
		builtIn: "This shelf shows only books with this tag",
	},
	publisher: {
		label: "Publisher",
		custom: "Showing only books from this publisher",
		builtIn: "This shelf shows only books from this publisher",
	},
} as const satisfies Record<
	SubjectKind,
	{ label: string; custom: string; builtIn: string }
>;

const tokenOf = (
	subject: Subject,
	names: SubjectNames,
	removable: boolean,
): BookPageToken => {
	const text = TOKEN_TEXT[subject.kind];
	const name = subjectName(subject, names);
	return {
		...subject,
		key: `${subject.kind}:${subject.id}`,
		label: name.kind === "named" ? `${text.label}: ${name.name}` : text.label,
		title: removable ? text.custom : text.builtIn,
		removable,
	};
};

/**
 * The search field's tokens: the built-in ids first, fixed, then the
 * custom ones, removable; each group in the order authors, series, tags,
 * publishers. A subject page's own subject is its heading, not a token.
 * A name not known (yet) leaves the label at its kind: "Tag".
 */
export const bookPageTokens = (
	place: Place,
	view: Pick<BookPageView, "builtIn" | "custom">,
	names: SubjectNames,
): BookPageToken[] => {
	const builtIn =
		place.kind === "allBooks" || place.kind === "shelf"
			? view.builtIn
			: listsWithout(view.builtIn, place);
	return [
		...subjectsOf(builtIn).map((subject) => tokenOf(subject, names, false)),
		...subjectsOf(differenceOf(view.custom, view.builtIn)).map((subject) =>
			tokenOf(subject, names, true),
		),
	];
};

/**
 * A book page's heading. `none`: the page has no heading (All Books).
 * `pending`: the subject's list hasn't loaded, so its name isn't known yet.
 * `missing`: the list has no such subject, or the shelf isn't available.
 */
export type BookPageTitle =
	| { kind: "none" }
	| { kind: "named"; name: string }
	| { kind: "pending" }
	| { kind: "missing" };

/**
 * The heading of a place's page: the subject's name or the shelf's. Pass
 * `null` for a list that is still loading, and the shelf from
 * `shelfForPlace`.
 */
export const bookPageTitle = (
	place: Place,
	names: SubjectNames,
	shelf: Option<SmartShelf>,
): BookPageTitle => {
	switch (place.kind) {
		case "allBooks":
			return { kind: "none" };
		case "shelf":
			return shelf.isSome
				? { kind: "named", name: shelf.value.name }
				: { kind: "missing" };
		default:
			return subjectName(place, names);
	}
};

/**
 * A shelf's filter merged with a search, for "Update shelf" and "Save as
 * new shelf…": lists united, `q`, `sort` and `unread` overriding. A shelf
 * already scoped to a library stays scoped when `libraryId` is unknown.
 */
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

/**
 * What a stored shelf holds besides the fields this app writes: another
 * version's fields, which an update here must not throw away.
 */
const fieldsKeptAsSaved = (filter: SmartShelfFilter): object =>
	Object.fromEntries(
		Object.entries(filter).filter(([key]) => !REWRITTEN_SHELF_FIELDS.has(key)),
	);

/** Whether two searches say the same thing. */
export const sameSearch = (
	first: BookPageSearch,
	second: BookPageSearch,
): boolean =>
	JSON.stringify(parseBookPageSearch(first)) ===
	JSON.stringify(parseBookPageSearch(second));

/**
 * What choosing a sort order or unread-only does: the page's next search
 * and, off a shelf's page, the preference to store.
 */
export interface FilterChange<TValue> {
	search: BookPageSearch;
	preference: Option<TValue>;
}

/**
 * Choosing a sort order. A shelf's page keeps it in the search, over the
 * shelf's saved one; every other page stores the preference and drops any
 * override the search held.
 */
export const sortOrderChange = (
	search: BookPageSearch,
	sortOrder: LibraryBookSortOrderKey,
	base: BookPageBase,
	onShelf: boolean,
): FilterChange<LibraryBookSortOrderKey> =>
	onShelf
		? { search: withSortOrder(search, sortOrder, base), preference: none() }
		: { search: withoutSortOrder(search), preference: some(sortOrder) };

/** Turning unread-only on or off, by the same rule as `sortOrderChange`. */
export const hideReadChange = (
	search: BookPageSearch,
	hideRead: boolean,
	base: BookPageBase,
	onShelf: boolean,
): FilterChange<boolean> =>
	onShelf
		? { search: withHideRead(search, hideRead, base), preference: none() }
		: { search: withoutHideRead(search), preference: some(hideRead) };

/** Where a book page goes when another library takes the window. */
export type AfterLibrarySwitch =
	| { kind: "stay" }
	/** A subject's id means nothing in the new library: its list page. */
	| { kind: "subjectList"; subject: SubjectKind }
	/** The shelf belongs to the old library: All Books. */
	| { kind: "allBooks" }
	/** The page stays, without the ids its search held. */
	| { kind: "search"; search: BookPageSearch };

/**
 * What a library switch does to a book page, as ids are library-local.
 * `shelf` is the place's shelf whatever library it belongs to.
 */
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

/** Why a page of a library that has books shows none. */
export type BookPageEmpty =
	/** The search text matches nothing. */
	| { kind: "search"; text: string }
	/** The filters the viewer added match nothing. */
	| { kind: "customFilters" }
	/** Unread only hides whatever the page has. */
	| { kind: "unreadOnly" }
	/** The place itself has no books. */
	| { kind: "place" };

/** The first thing to undo on a page with no books to show. */
export const bookPageEmpty = (
	view: Pick<BookPageView, "query" | "hideRead" | "custom">,
): BookPageEmpty => {
	const text = view.query.trim();
	if (text.length > 0) return { kind: "search", text };
	if (subjectsOf(view.custom).length > 0) return { kind: "customFilters" };
	return view.hideRead ? { kind: "unreadOnly" } : { kind: "place" };
};

/** An empty page's words, and its button's if it has a way to show more. */
export interface BookPageEmptyCopy {
	title: string;
	description: Option<string>;
	action: Option<string>;
}

const NO_BOOKS_IN_PLACE = {
	allBooks: "No books",
	author: "No books by this author",
	series: "No books in this series",
	tag: "No books with this tag",
	publisher: "No books from this publisher",
	shelf: "No books on this shelf",
} as const satisfies Record<Place["kind"], string>;

/**
 * What an empty page says. Off All Books the words stay within the page:
 * "here", and never "Show all books".
 */
export const bookPageEmptyCopy = (
	place: Place,
	empty: BookPageEmpty,
): BookPageEmptyCopy => {
	const everywhere = place.kind === "allBooks";
	switch (empty.kind) {
		case "search":
			return {
				title: everywhere
					? `No books match “${empty.text}”`
					: `No books here match “${empty.text}”`,
				description: some(
					"Search looks at titles and authors. Check the spelling, or try fewer words.",
				),
				action: some("Clear search"),
			};
		case "customFilters":
			return {
				title: everywhere
					? "No books match these filters"
					: "No books here match the filters you added",
				description: some("No book has all of them."),
				action: some(everywhere ? "Clear filters" : "Clear added filters"),
			};
		case "unreadOnly":
			return {
				title: everywhere ? "No unread books" : "No unread books here",
				description: some("Unread only is on, so finished books are hidden."),
				action: some(everywhere ? "Show all books" : "Show finished books"),
			};
		case "place":
			return {
				title: NO_BOOKS_IN_PLACE[place.kind],
				description:
					place.kind === "shelf"
						? some("Nothing in the library matches this shelf’s filters.")
						: none(),
				action: none(),
			};
	}
};

/** Whether any author, series, tag or publisher is in the lists. */
export const hasSubjectIds = (lists: SubjectIdLists): boolean =>
	subjectsOf(lists).length > 0;

/** Whether the router's match is the page of this shelf. */
export const showsShelf = (match: BookPageMatch, shelfId: string): boolean =>
	match.kind === "page" &&
	match.place.kind === "shelf" &&
	match.place.id === shelfId;

/** The page the window is showing, as far as the book pages go. */
export interface ShowingPage {
	/** Whether it is a book page, and which. */
	bookPage: BookPageMatch;
	/** The book page's search; empty on any other page. */
	search: BookPageSearch;
}

const NO_SEARCH: BookPageSearch = {};

/**
 * Reads the router's innermost match, the page that is on screen, as a
 * book page with its search. No match is no book page.
 */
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

/** A book page that can't show: a subject or shelf that isn't there. */
export type UnavailablePage = SubjectKind | "shelf";

/** An unavailable page's words, and its button's: the way out. */
export interface UnavailablePageCopy {
	title: string;
	description: string;
	action: string;
}

const NOT_IN_LIBRARY =
	"It may have been removed, or the link may come from another library.";

const UNAVAILABLE_PAGE = {
	author: {
		title: "Author not found",
		description: `This author isn’t in the library. ${NOT_IN_LIBRARY}`,
		action: "Show all authors",
	},
	series: {
		title: "Series not found",
		description: `This series isn’t in the library. ${NOT_IN_LIBRARY}`,
		action: "Show all series",
	},
	tag: {
		title: "Tag not found",
		description: `This tag isn’t in the library. ${NOT_IN_LIBRARY}`,
		action: "Show all tags",
	},
	publisher: {
		title: "Publisher not found",
		description: `This publisher isn’t in the library. ${NOT_IN_LIBRARY}`,
		action: "Show all publishers",
	},
	shelf: {
		title: "This shelf isn’t available",
		description: "It may have been deleted, or it belongs to another library.",
		action: "Show all books",
	},
} as const satisfies Record<UnavailablePage, UnavailablePageCopy>;

/**
 * What the page of an unknown subject, or of a shelf that is gone or
 * another library's, says in place of books.
 */
export const unavailablePageCopy = (
	what: UnavailablePage,
): UnavailablePageCopy => UNAVAILABLE_PAGE[what];

/** Where an unavailable page's button leads: the subject's list, or All Books. */
export const unavailablePageExit = (
	what: UnavailablePage,
): SubjectListLink | { to: typeof BOOK_PAGE_ROUTE_ID.allBooks } =>
	what === "shelf"
		? { to: BOOK_PAGE_ROUTE_ID.allBooks }
		: subjectListLink(what);
