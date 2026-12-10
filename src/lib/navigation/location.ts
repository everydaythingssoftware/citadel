import type {
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
import { none, type Option, some } from "@/lib/option";
import {
	type BookRouteFilters,
	cleanRoute,
	ROUTE_FILTER_KINDS,
	type RouteFilterKind,
	routePlace,
	routeValues,
} from "@/lib/shelves";
import { rankSuggestions } from "@/lib/suggestions";

/**
 * Where the library is open. Every filter combines with every other: an
 * author, a series, tags and publishers, as many of each as wanted. The
 * place is what the page is about, its first author or else its first
 * series, and it names and lays out the page; every other value narrows
 * it, as a filter.
 */
export type Place =
	| { kind: "author"; id: string }
	| { kind: "series"; id: number };

/** One value to add to the view's filters. */
export type Destination =
	| { kind: "authors"; id: string }
	| { kind: "series"; id: number }
	| { kind: "tags"; id: number }
	| { kind: "publishers"; id: number };

/** The names the library's lists give each id, for labels. */
export interface LocationNames {
	authors: LibraryAuthor[];
	series: LibrarySeries[];
	tags: LibraryTag[] | null;
	publishers: LibraryPublisher[] | null;
}

export const placeOf = (route: BookRouteFilters): Option<Place> => {
	const place = routePlace(route);
	return place === undefined ? none() : some(place);
};

/** The view without one value; the next author or series becomes the place. */
export const withoutValue = (
	route: BookRouteFilters,
	destination: Destination,
): BookRouteFilters =>
	cleanRoute({
		...route,
		[destination.kind]: (
			routeValues(route, destination.kind) as (string | number)[]
		).filter((value) => value !== destination.id),
	});

/** The view without its place: what removing the place's token leaves. */
export const widen = (route: BookRouteFilters): BookRouteFilters => {
	const place = routePlace(route);
	return place === undefined
		? route
		: withoutValue(
				route,
				place.kind === "author"
					? { kind: "authors", id: place.id }
					: { kind: "series", id: place.id },
			);
};

/** The view without every value of one kind. */
export const withoutKind = (
	route: BookRouteFilters,
	kind: RouteFilterKind,
): BookRouteFilters => cleanRoute({ ...route, [kind]: [] });

/** Going somewhere from here adds to what the view shows. */
export const goTo = (
	route: BookRouteFilters,
	destination: Destination,
): BookRouteFilters =>
	cleanRoute({
		...route,
		[destination.kind]: [
			...(routeValues(route, destination.kind) as (string | number)[]),
			destination.id,
		],
	});

/** Whether the view already shows a value. */
export const showsValue = (
	route: BookRouteFilters,
	destination: Destination,
): boolean =>
	(routeValues(route, destination.kind) as (string | number)[]).includes(
		destination.id,
	);

/** Turns a value on, or off if it is on. */
export const toggleValue = (
	route: BookRouteFilters,
	destination: Destination,
): BookRouteFilters =>
	showsValue(route, destination)
		? withoutValue(route, destination)
		: goTo(route, destination);

const placeName = (place: Place, names: LocationNames): string =>
	place.kind === "author"
		? (names.authors.find((author) => author.id === place.id)?.name ?? "Author")
		: (names.series.find((series) => series.id === place.id)?.name ?? "Series");

const SCOPES: Record<RouteFilterKind, string> = {
	authors: "Author",
	series: "Series",
	tags: "Tag",
	publishers: "Publisher",
};

/** A value's name, from the library's lists. */
export const valueName = (
	destination: Destination,
	names: LocationNames,
): string => {
	const scope = SCOPES[destination.kind];
	const entries: { id: string | number; name: string }[] =
		destination.kind === "authors"
			? names.authors
			: destination.kind === "series"
				? names.series
				: destination.kind === "tags"
					? (names.tags ?? [])
					: (names.publishers ?? []);
	return entries.find((entry) => entry.id === destination.id)?.name ?? scope;
};

export interface LocationToken {
	kind: "place" | "filter";
	/** A stable key: the value's kind and id. */
	key: string;
	/** The whole token in words, e.g. "Tag is Fiction". */
	label: string;
	/** A filter's field ("Tag"), shown quietly before its value. */
	scope?: string;
	/** What the token shows after its scope. */
	text: string;
	/** Where removing the token leads. */
	without: BookRouteFilters;
}

/** The search field's tokens: the place first, then every other value. */
export const locationTokens = (
	route: BookRouteFilters,
	names: LocationNames,
): LocationToken[] => {
	const place = placeOf(route);
	const placeKey = place.isSome
		? `${place.value.kind === "author" ? "authors" : "series"}:${place.value.id}`
		: null;
	const filters = ROUTE_FILTER_KINDS.flatMap((kind) =>
		(routeValues(route, kind) as (string | number)[]).map(
			(id) => ({ kind, id }) as Destination,
		),
	)
		.filter(
			(destination) => `${destination.kind}:${destination.id}` !== placeKey,
		)
		.map((destination) => {
			const scope = SCOPES[destination.kind];
			const text = valueName(destination, names);
			return {
				kind: "filter" as const,
				key: `${destination.kind}:${destination.id}`,
				label: `${scope} is ${text}`,
				scope,
				text,
				without: withoutValue(route, destination),
			};
		});
	return [
		...(place.isSome && placeKey !== null
			? [
					{
						kind: "place" as const,
						key: placeKey,
						label: placeName(place.value, names),
						text: placeName(place.value, names),
						without: widen(route),
					},
				]
			: []),
		...filters,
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
	destination: { kind: "tags" as const, id: tag.id },
});

/**
 * What the find field offers besides searching titles and authors. Empty,
 * it shows the tags the books on screen carry, most books first, to browse
 * by. Typed into, it offers authors, series, tags and publishers, each
 * under its kind with its book count; within an author or series, only the
 * tags its books carry. Choosing one adds it to what the view shows. What
 * the view already shows is left out.
 */
export const searchSuggestions = (
	query: string,
	route: BookRouteFilters,
	names: LocationNames,
	viewTags: ViewTag[] = [],
): SuggestionGroup[] => {
	// Within an author or a series, tags offer only what its books carry,
	// counted there.
	const inPlace = routePlace(route) !== undefined;
	const tagIds = routeValues(route, "tags");
	const authorIds = routeValues(route, "authors");
	const seriesIds = routeValues(route, "series");
	const publisherIds = routeValues(route, "publishers");
	if (query.trim().length === 0) {
		const tags = viewTags
			.filter((tag) => !tagIds.includes(tag.id))
			.map((tag) => tagSuggestion(tag, tag.count));
		return tags.length > 0
			? [{ heading: "Tags on these books", items: tags }]
			: [];
	}
	const groups: SuggestionGroup[] = [
		{
			heading: "Authors",
			items: ranked(
				names.authors.filter((author) => !authorIds.includes(author.id)),
				query,
			).map((author) => ({
				label: author.name,
				detail: count(author.book_count),
				destination: { kind: "authors" as const, id: author.id },
			})),
		},
		{
			heading: "Series",
			items: ranked(
				names.series.filter((series) => !seriesIds.includes(series.id)),
				query,
			).map((series) => ({
				label: series.name,
				detail: count(series.book_count),
				destination: { kind: "series" as const, id: series.id },
			})),
		},
		{
			heading: "Tags",
			items: inPlace
				? ranked(
						viewTags.filter((tag) => !tagIds.includes(tag.id)),
						query,
					).map((tag) => tagSuggestion(tag, tag.count))
				: ranked(
						(names.tags ?? []).filter((tag) => !tagIds.includes(tag.id)),
						query,
					).map((tag) => tagSuggestion(tag, tag.book_count)),
		},
		{
			heading: "Publishers",
			items: ranked(
				(names.publishers ?? []).filter(
					(publisher) => !publisherIds.includes(publisher.id),
				),
				query,
			).map((publisher) => ({
				label: publisher.name,
				detail: count(publisher.book_count),
				destination: { kind: "publishers" as const, id: publisher.id },
			})),
		},
	];
	return groups.filter((group) => group.items.length > 0);
};
