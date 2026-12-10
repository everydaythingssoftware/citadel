import type {
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
import { none, type Option, some } from "@/lib/option";
import type { BookRouteFilters } from "@/lib/shelves";
import { rankSuggestions } from "@/lib/suggestions";

/**
 * Where the library is open. A place (an author or a series) is what the
 * page is about; filters (a tag, a publisher) narrow whatever is showing.
 * There is one place at a time. Going to another place starts it clean:
 * a filter from before could leave it empty, with nothing saying why.
 */
export type Place =
	| { kind: "author"; id: string }
	| { kind: "series"; id: number };

export type FilterKind = "tag" | "publisher";

export type Destination =
	| { kind: "place"; place: Place }
	| { kind: "filter"; filter: FilterKind; id: number };

/** The names the library's lists give each id, for labels. */
export interface LocationNames {
	authors: LibraryAuthor[];
	series: LibrarySeries[];
	tags: LibraryTag[] | null;
	publishers: LibraryPublisher[] | null;
}

export const placeOf = (route: BookRouteFilters): Option<Place> => {
	if (route.author_id !== undefined)
		return some({ kind: "author", id: route.author_id });
	if (route.series_id !== undefined)
		return some({ kind: "series", id: route.series_id });
	return none();
};

/** The filters alone: what widening keeps. */
export const widen = ({
	tag_id,
	publisher_id,
}: BookRouteFilters): BookRouteFilters => ({
	...(tag_id !== undefined && { tag_id }),
	...(publisher_id !== undefined && { publisher_id }),
});

export const withoutFilter = (
	route: BookRouteFilters,
	filter: FilterKind,
): BookRouteFilters => {
	const { tag_id, publisher_id, ...rest } = route;
	return {
		...rest,
		...(filter !== "tag" && tag_id !== undefined && { tag_id }),
		...(filter !== "publisher" &&
			publisher_id !== undefined && { publisher_id }),
	};
};

const placeRoute = (place: Place): BookRouteFilters =>
	place.kind === "author" ? { author_id: place.id } : { series_id: place.id };

/**
 * Going somewhere from here: a place replaces the current one, and its
 * filters with it, so it shows the books its suggestion counted; a filter
 * is added to (or replaces one of its kind in) the view.
 */
export const goTo = (
	route: BookRouteFilters,
	destination: Destination,
): BookRouteFilters => {
	if (destination.kind === "place") {
		return placeRoute(destination.place);
	}
	const key = destination.filter === "tag" ? "tag_id" : "publisher_id";
	return { ...route, [key]: destination.id };
};

const placeName = (place: Place, names: LocationNames): string =>
	place.kind === "author"
		? (names.authors.find((author) => author.id === place.id)?.name ?? "Author")
		: (names.series.find((series) => series.id === place.id)?.name ?? "Series");

export interface LocationToken {
	kind: "place" | "filter";
	/** The whole token in words, e.g. "Tag is Fiction". */
	label: string;
	/** A filter's field ("Tag"), shown quietly before its value. */
	scope?: string;
	/** What the token shows after its scope. */
	text: string;
	/** Where removing the token leads: widening for a place. */
	without: BookRouteFilters;
}

/** The search field's tokens: the place first, then each filter. */
export const locationTokens = (
	route: BookRouteFilters,
	names: LocationNames,
): LocationToken[] => {
	const place = placeOf(route);
	const tag =
		route.tag_id === undefined
			? undefined
			: (names.tags?.find((entry) => entry.id === route.tag_id)?.name ?? "Tag");
	const publisher =
		route.publisher_id === undefined
			? undefined
			: (names.publishers?.find((entry) => entry.id === route.publisher_id)
					?.name ?? "Publisher");
	return [
		...(place.isSome
			? [
					{
						kind: "place" as const,
						label: placeName(place.value, names),
						text: placeName(place.value, names),
						without: widen(route),
					},
				]
			: []),
		...(tag !== undefined
			? [
					{
						kind: "filter" as const,
						label: `Tag is ${tag}`,
						scope: "Tag",
						text: tag,
						without: withoutFilter(route, "tag"),
					},
				]
			: []),
		...(publisher !== undefined
			? [
					{
						kind: "filter" as const,
						label: `Publisher is ${publisher}`,
						scope: "Publisher",
						text: publisher,
						without: withoutFilter(route, "publisher"),
					},
				]
			: []),
	];
};

export const SECTION = {
	allBooks: "allBooks",
	authors: "authors",
	series: "series",
	tags: "tags",
	publishers: "publishers",
} as const;

export type Section = (typeof SECTION)[keyof typeof SECTION];

const SECTION_PATHS: Record<Section, { path: string; label: string }> = {
	allBooks: { path: "/", label: "All Books" },
	authors: { path: "/authors", label: "Authors" },
	series: { path: "/series", label: "Series" },
	tags: { path: "/tags", label: "Tags" },
	publishers: { path: "/publishers", label: "Publishers" },
};

export interface Heading {
	title: string;
	/** The section above the page, which its name links to: Up. */
	parent: Option<{ label: string; path: string }>;
	/** The section the page belongs to, for the sidebar and a subtitle. */
	section: Section;
}

/** The page's name and the section it sits in. */
export const headingFor = (
	pathname: string,
	route: BookRouteFilters,
	names: LocationNames,
): Heading => {
	const listSection = (
		Object.entries(SECTION_PATHS) as [Section, { path: string }][]
	).find(([id, { path }]) => id !== "allBooks" && path === pathname);
	if (listSection !== undefined) {
		const [section] = listSection;
		return { title: SECTION_PATHS[section].label, parent: none(), section };
	}
	const place = placeOf(route);
	if (!place.isSome) {
		return {
			title: SECTION_PATHS.allBooks.label,
			parent: none(),
			section: SECTION.allBooks,
		};
	}
	const section =
		place.value.kind === "author" ? SECTION.authors : SECTION.series;
	return {
		title: placeName(place.value, names),
		parent: some(SECTION_PATHS[section]),
		section,
	};
};

export interface Suggestion {
	label: string;
	/** How many books it has, e.g. "23". */
	detail: string;
	destination: Destination;
}

export interface SuggestionGroup {
	heading: string;
	items: Suggestion[];
}

const MAX_PER_KIND = 4;

const ranked = <TEntry extends { name: string }>(
	entries: TEntry[],
	query: string,
): TEntry[] => {
	const byName = new Map<string, TEntry>();
	for (const entry of entries)
		if (!byName.has(entry.name)) byName.set(entry.name, entry);
	return rankSuggestions([...byName.keys()], [], query)
		.slice(0, MAX_PER_KIND)
		.flatMap((name) => {
			const entry = byName.get(name);
			return entry === undefined ? [] : [entry];
		});
};

const count = (value: number) => new Intl.NumberFormat("en-US").format(value);

/** A tag the books on screen carry, with how many of them do. */
export interface ViewTag {
	id: number;
	name: string;
	count: number;
}

const tagSuggestion = (tag: { id: number; name: string }, books: number) => ({
	label: tag.name,
	detail: count(books),
	destination: {
		kind: "filter" as const,
		filter: "tag" as const,
		id: tag.id,
	},
});

/**
 * What the find field offers besides searching titles and authors. Empty,
 * it shows the tags the books on screen carry, most books first, to browse
 * by. Typed into, it offers authors and series to go to, then tags and
 * publishers to filter by, each under its kind with its book count; within
 * an author or series, only the tags its books carry. What the view
 * already shows is left out.
 */
export const searchSuggestions = (
	query: string,
	route: BookRouteFilters,
	names: LocationNames,
	viewTags: ViewTag[] = [],
): SuggestionGroup[] => {
	// Within an author or a series, a filter offers only what its books
	// carry, counted there; going elsewhere still offers the whole library.
	const inPlace =
		route.author_id !== undefined || route.series_id !== undefined;
	if (query.trim().length === 0) {
		const tags = viewTags
			.filter((tag) => tag.id !== route.tag_id)
			.map((tag) => tagSuggestion(tag, tag.count));
		return tags.length > 0
			? [{ heading: "Tags on these books", items: tags }]
			: [];
	}
	const groups: SuggestionGroup[] = [
		{
			heading: "Authors",
			items: ranked(
				names.authors.filter((author) => author.id !== route.author_id),
				query,
			).map((author) => ({
				label: author.name,
				detail: count(author.book_count),
				destination: {
					kind: "place" as const,
					place: { kind: "author" as const, id: author.id },
				},
			})),
		},
		{
			heading: "Series",
			items: ranked(
				names.series.filter((series) => series.id !== route.series_id),
				query,
			).map((series) => ({
				label: series.name,
				detail: count(series.book_count),
				destination: {
					kind: "place" as const,
					place: { kind: "series" as const, id: series.id },
				},
			})),
		},
		{
			heading: "Tags",
			items: inPlace
				? ranked(
						viewTags.filter((tag) => tag.id !== route.tag_id),
						query,
					).map((tag) => tagSuggestion(tag, tag.count))
				: ranked(
						(names.tags ?? []).filter((tag) => tag.id !== route.tag_id),
						query,
					).map((tag) => tagSuggestion(tag, tag.book_count)),
		},
		...(inPlace
			? []
			: [
					{
						heading: "Publishers",
						items: ranked(
							(names.publishers ?? []).filter(
								(publisher) => publisher.id !== route.publisher_id,
							),
							query,
						).map((publisher) => ({
							label: publisher.name,
							detail: count(publisher.book_count),
							destination: {
								kind: "filter" as const,
								filter: "publisher" as const,
								id: publisher.id,
							},
						})),
					},
				]),
	];
	return groups.filter((group) => group.items.length > 0);
};
