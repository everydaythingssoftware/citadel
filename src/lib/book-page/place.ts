import type { GoDestination } from "@/bindings";
import { none, type Option, some } from "@/lib/option";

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

export const integerId = (value: unknown): Option<number> => {
	const id =
		typeof value === "string" && ID_PATTERN.test(value) ? Number(value) : value;
	return typeof id === "number" &&
		Number.isInteger(id) &&
		id >= 1 &&
		id <= MAX_ID
		? some(id)
		: none();
};

export const authorId = (value: unknown): Option<string> => {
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

const SUBJECT_LIST = {
	author: { destination: "authors", to: "/authors" },
	series: { destination: "series", to: "/series" },
	tag: { destination: "tags", to: "/tags" },
	publisher: { destination: "publishers", to: "/publishers" },
} as const satisfies Record<
	SubjectKind,
	{ destination: GoDestination; to: string }
>;

/** Reads the router's current match (route id and raw params) into a book page. */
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

/** The link to a subject kind's list page: `/authors` for an author. */
export interface SubjectListLink {
	to: (typeof SUBJECT_LIST)[SubjectKind]["to"];
}

export const subjectListLink = (kind: SubjectKind): SubjectListLink => ({
	to: SUBJECT_LIST[kind].to,
});

/** A place's own pathname (`/authors/12`), by which its page recognises its entry. */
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

type PlaceSidebarItem =
	| { kind: "route"; id: GoDestination }
	| { kind: "shelf"; id: string };

/** The sidebar item the router's match lights; none when not a book page. */
export const bookPageSidebarItem = (
	match: BookPageMatch,
): Option<PlaceSidebarItem> => {
	switch (match.kind) {
		case "none":
			return none();
		case "invalid":
			return some({
				kind: "route",
				id: SUBJECT_LIST[match.subject].destination,
			});
		case "page":
			switch (match.place.kind) {
				case "allBooks":
					return some({ kind: "route", id: "allBooks" });
				case "shelf":
					return some({ kind: "shelf", id: match.place.id });
				default:
					return some({
						kind: "route",
						id: SUBJECT_LIST[match.place.kind].destination,
					});
			}
	}
};

/** Whether the router's match is the page of this shelf. */
export const showsShelf = (match: BookPageMatch, shelfId: string): boolean =>
	match.kind === "page" &&
	match.place.kind === "shelf" &&
	match.place.id === shelfId;
