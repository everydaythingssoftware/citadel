import type {
	LibraryAuthor,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
	ReadState,
} from "@/bindings";
import {
	type FilterField,
	type FilterValue,
	POLARITY,
	STATUS_VALUES,
} from "@/lib/filter-conditions";
import {
	type FilterCondition,
	type FilterExpression,
	isFilterCondition,
} from "@/lib/filter-expression";
import { pickValueInExpression } from "@/lib/filter-groups";
import { none, type Option, some } from "@/lib/option";
import {
	type BookRouteFilters,
	cleanRoute,
	type RouteFilterKind,
	type RoutePlace,
	routePlace,
	routeValues,
} from "@/lib/shelves";
import { rankSuggestions } from "@/lib/suggestions";

/**
 * Where the library is open. Every filter combines with every other: an
 * author, a series, tags and publishers, as many of each as wanted. A
 * place's own page (an author's, a series', a tag's or a publisher's) is
 * about that place, which names and lays out the page; every other value
 * narrows it, as a filter. All Books and shelves have no place.
 */
export type Place = RoutePlace;

/** One route value to add to the view's filters. */
export type RouteDestination =
	| { kind: "authors"; id: string }
	| { kind: "series"; id: number }
	| { kind: "tags"; id: number }
	| { kind: "publishers"; id: number };

/** One filter condition a suggestion adds. */
export type Destination =
	| RouteDestination
	| { kind: "status"; value: ReadState };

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

/** The value a place holds in the route. */
export const placeValueOf = (place: Place): RouteDestination => {
	switch (place.kind) {
		case "author":
			return { kind: "authors", id: place.id };
		case "series":
			return { kind: "series", id: place.id };
		case "tag":
			return { kind: "tags", id: place.id };
		case "publisher":
			return { kind: "publishers", id: place.id };
	}
};

/** Adds a value to what the view shows: one more filter, never a place. */
export const goTo = (
	route: BookRouteFilters,
	destination: RouteDestination,
): BookRouteFilters =>
	cleanRoute({
		...route,
		[destination.kind]: [
			...(routeValues(route, destination.kind) as (string | number)[]),
			destination.id,
		],
	});

const placeName = (place: Place, names: LocationNames): string => {
	switch (place.kind) {
		case "author":
			return (
				names.authors.find((author) => author.id === place.id)?.name ?? "Author"
			);
		case "series":
			return (
				names.series.find((series) => series.id === place.id)?.name ?? "Series"
			);
		case "tag":
			return names.tags?.find((tag) => tag.id === place.id)?.name ?? "Tag";
		case "publisher":
			return (
				names.publishers?.find((publisher) => publisher.id === place.id)
					?.name ?? "Publisher"
			);
	}
};

const PLACE_SECTION = {
	author: "authors",
	series: "series",
	tag: "tags",
	publisher: "publishers",
} as const satisfies Record<Place["kind"], Section>;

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
	const section = PLACE_SECTION[place.value.kind];
	return {
		title: placeName(place.value, names),
		parent: some(SECTION_PATHS[section]),
		section,
	};
};

export interface Suggestion {
	label: string;
	destination: Destination;
}

export interface SuggestionGroup {
	heading: string;
	items: Suggestion[];
}

const destinationFilter = (
	destination: Destination,
): { field: FilterField; value: FilterValue } => {
	switch (destination.kind) {
		case "authors":
			return { field: "authors", value: destination.id };
		case "series":
			return { field: "series", value: destination.id };
		case "tags":
			return { field: "tags", value: destination.id };
		case "publishers":
			return { field: "publishers", value: destination.id };
		case "status":
			return { field: "status", value: destination.value };
	}
};

/** A Find… suggestion added to the current filter expression, at the top level. */
export const addSuggestionToExpression = (
	expression: FilterExpression,
	destination: Destination,
): FilterExpression => {
	const { field, value } = destinationFilter(destination);
	return pickValueInExpression(expression, field, value, POLARITY.include);
};

const expressionConditions = (
	expression: FilterExpression | null,
): FilterCondition[] =>
	expression === null
		? []
		: expression.items.flatMap((item) =>
				isFilterCondition(item) ? [item] : item.items.filter(isFilterCondition),
			);

const activeRouteValues = (
	route: BookRouteFilters,
	activeExpression: FilterExpression | null,
	field: RouteFilterKind,
): (string | number)[] => {
	const fromRoute = routeValues(route, field) as (string | number)[];
	const fromExpression = expressionConditions(activeExpression)
		.filter(
			(item) =>
				item.field === field && item.verb !== "isNot" && item.verb !== "noneOf",
		)
		.flatMap((item) => item.values);
	return [...new Set([...fromRoute, ...fromExpression])];
};

const activeStatusOf = (
	activeExpression: FilterExpression | null,
): ReadState | null => {
	for (const item of expressionConditions(activeExpression)) {
		if (item.field !== "status") continue;
		const [value] = item.values;
		if (value === "Read" || value === "Unread") return value;
	}
	return null;
};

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

/** A tag the books on screen carry, with how many of them do. */
export interface ViewTag {
	id: number;
	name: string;
	count: number;
}

const tagSuggestion = (tag: { id: number; name: string }) => ({
	label: tag.name,
	destination: { kind: "tags" as const, id: tag.id },
});

/**
 * What the find field offers besides searching titles and authors. Empty,
 * it shows the tags the books on screen carry, most books first, to browse
 * by. Typed into, it offers authors, series, tags and publishers, each
 * under its kind; within an author or series, only the
 * tags its books carry. Choosing one adds it to what the view shows. What
 * the view already shows is left out.
 */
export const searchSuggestions = (
	query: string,
	route: BookRouteFilters,
	names: LocationNames,
	viewTags: ViewTag[] = [],
	activeExpression: FilterExpression | null = null,
): SuggestionGroup[] => {
	// Within an author or a series, tags offer only what its books carry.
	const inPlace = routePlace(route) !== undefined;
	const tagIds = activeRouteValues(route, activeExpression, "tags");
	const authorIds = activeRouteValues(route, activeExpression, "authors");
	const seriesIds = activeRouteValues(route, activeExpression, "series");
	const publisherIds = activeRouteValues(route, activeExpression, "publishers");
	const activeStatus = activeStatusOf(activeExpression);
	if (query.trim().length === 0) {
		const tags = viewTags
			.filter((tag) => !tagIds.includes(tag.id))
			.map((tag) => tagSuggestion(tag));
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
				destination: { kind: "series" as const, id: series.id },
			})),
		},
		{
			heading: "Tags",
			items: inPlace
				? ranked(
						viewTags.filter((tag) => !tagIds.includes(tag.id)),
						query,
					).map((tag) => tagSuggestion(tag))
				: ranked(
						(names.tags ?? []).filter((tag) => !tagIds.includes(tag.id)),
						query,
					).map((tag) => tagSuggestion(tag)),
		},
		{
			heading: "Status",
			items: ranked(
				STATUS_VALUES.filter((value) => value !== activeStatus).map(
					(value) => ({ name: value }),
				),
				query,
			).map(({ name }) => ({
				label: name,
				destination: { kind: "status" as const, value: name },
			})),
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
				destination: { kind: "publishers" as const, id: publisher.id },
			})),
		},
	];
	return groups.filter((group) => group.items.length > 0);
};
