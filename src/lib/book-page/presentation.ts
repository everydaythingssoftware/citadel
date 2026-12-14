import type {
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
import { none, type Option, some } from "@/lib/option";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	BOOK_PAGE_ROUTE_ID,
	type Place,
	type Subject,
	type SubjectKind,
	type SubjectListLink,
	subjectListLink,
} from "./place";
import { differenceOf, listsWithout, subjectsOf } from "./search";
import type { BookPageView } from "./view";

/** The library's lists for resolving subject names (`null` while loading). */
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

export type BookPageToken = Subject & {
	key: string;
	label: string;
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
 * The search field's tokens: built-in ids first (fixed), then custom ones
 * (removable). A subject page's own subject is its heading, not a token.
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

export type BookPageTitle =
	| { kind: "none" }
	| { kind: "named"; name: string }
	| { kind: "pending" }
	| { kind: "missing" };

/** The heading of a place's page: the subject's name or the shelf's. */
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

export type BookPageEmpty =
	| { kind: "search"; text: string }
	| { kind: "customFilters" }
	| { kind: "unreadOnly" }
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

interface BookPageEmptyCopy {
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

export type UnavailablePage = SubjectKind | "shelf";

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

export const unavailablePageCopy = (
	what: UnavailablePage,
): UnavailablePageCopy => UNAVAILABLE_PAGE[what];

export const unavailablePageExit = (
	what: UnavailablePage,
): SubjectListLink | { to: typeof BOOK_PAGE_ROUTE_ID.allBooks } =>
	what === "shelf"
		? { to: BOOK_PAGE_ROUTE_ID.allBooks }
		: subjectListLink(what);
