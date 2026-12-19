import type { SourceFeedRef } from "@/bindings";
import { ALL_BOOKS_FILTER, type BookGridFilter } from "@/lib/book-page-cache";
import { stateFromExpression } from "@/lib/filter-expression";
import { pageGridFilter } from "@/lib/page-grid-filter";
import type {
	ShelfRules,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { layerView, layerWithRoute, type ShelfLayer } from "@/lib/shelf-layer";
import {
	NO_MEMBERS,
	type ShelfMembers,
	shelfMembers,
} from "@/lib/shelf-members";
import {
	type BookRouteFilters,
	type RoutePlace,
	type ShownView,
	type ViewListField,
	shelfFilterOf,
	shelfHasRules,
	shownFromShelfFilter,
} from "@/lib/shelves";

const NO_EXCLUSIONS: readonly string[] = [];

/** A page's view fields, flat or with one grouped expression. */
export interface BooksPageView {
	query: string;
	sortOrder: SmartShelfFilter["sortOrder"];
	hideRead: boolean;
	languages: string[];
	formats: string[];
	excludedLanguages: string[];
	excludedFormats: string[];
	viewAnyOf: ViewListField[];
	emptyFields: ViewListField[];
	excludedEmptyFields: ViewListField[];
	sequence: SmartShelfFilter["sequence"];
	readState: SmartShelfFilter["readState"];
}

/** The place a page is about, as a value effects can compare. */
export const routePlaceKey = (place: RoutePlace | undefined): string =>
	place === undefined ? "" : `${place.kind}:${place.id}`;

/** The page's books added and left out by hand, from its shelf or left-out list. */
export const pageMembers = (
	shelfFilter: SmartShelfFilter | null,
	leftOutBooks: readonly string[],
): ShelfMembers =>
	shelfFilter !== null
		? shelfMembers(shelfFilter)
		: leftOutBooks.length === 0
			? NO_MEMBERS
			: { included: [], excluded: [...leftOutBooks] };

/** Members narrowed by the temporary exclusions laid over a shelf. */
export const withLayerExclusions = (
	members: ShelfMembers,
	excluded: readonly string[],
): ShelfMembers =>
	excluded.length > 0
		? {
				...members,
				excluded: [...new Set([...members.excluded, ...excluded])],
			}
		: members;

/** The shelf's own view as shown: the draft while editing, else as saved. */
export const pageShelfShown = (
	shelfFilter: SmartShelfFilter | null,
	editingShown: ShownView | null,
): ShownView | null =>
	shelfFilter === null
		? null
		: editingShown !== null
			? editingShown
			: shownFromShelfFilter(shelfFilter);

/** What the page shows: a shelf's view, or its own flat filters and rules. */
export const pageShown = ({
	shelfShown,
	route,
	storedRules,
	view,
}: {
	shelfShown: ShownView | null;
	route: BookRouteFilters;
	storedRules: ShelfRules | null;
	view: BooksPageView;
}): ShownView => {
	if (shelfShown !== null) return shelfShown;
	const activeRules = route.rules ?? storedRules;
	const activeNonFlat =
		activeRules !== null && stateFromExpression(activeRules) === null
			? activeRules
			: null;
	const flatView = activeNonFlat === null;
	return {
		query: view.query,
		sortOrder: view.sortOrder,
		hideRead: flatView && view.hideRead,
		languages: flatView ? view.languages : [],
		formats: flatView ? view.formats : [],
		excludedLanguages: flatView ? view.excludedLanguages : [],
		excludedFormats: flatView ? view.excludedFormats : [],
		viewAnyOf: flatView ? view.viewAnyOf : [],
		emptyFields: flatView ? view.emptyFields : [],
		excludedEmptyFields: flatView ? view.excludedEmptyFields : [],
		sequence: flatView ? view.sequence : null,
		readState: flatView ? view.readState : null,
		route,
		...(activeNonFlat !== null ? { rules: activeNonFlat } : {}),
	};
};

/** Whether the open shelf shows only hand-added books: no rules of its own. */
export const manualShelfOf = (
	openShelf: boolean,
	shown: ShownView,
	libraryId: string | undefined,
): boolean => openShelf && !shelfHasRules(shelfFilterOf(shown, libraryId));

/** The layer over the open shelf, with its route filters laid over it. */
export const pageLayer = ({
	layerShelfId,
	shelfId,
	sessionLayer,
	route,
}: {
	layerShelfId: string | null;
	shelfId: string | undefined;
	sessionLayer: ShelfLayer;
	route: BookRouteFilters;
}): ShelfLayer =>
	layerShelfId !== null && shelfId !== undefined
		? layerWithRoute(sessionLayer, route)
		: sessionLayer;

/** Books temporarily left out by the layer over the open shelf. */
export const pageLayerExcluded = (
	layerShelfId: string | null,
	layer: ShelfLayer,
): readonly string[] =>
	layerShelfId !== null
		? (layer.excludedBookIds ?? NO_EXCLUSIONS)
		: NO_EXCLUSIONS;

/** The grid query for the page: its view, members, and any layer over it. */
export const booksPageFilter = ({
	shown,
	query,
	members,
	layered,
	layer,
	layerQuery,
	sortOrder,
	bySeries,
	onlyIncluded,
	sourceShelfId = null,
	draftSourceFeeds = [],
}: {
	shown: ShownView;
	query: string;
	members: ShelfMembers;
	layered: boolean;
	layer: ShelfLayer;
	layerQuery: string;
	sortOrder: BookGridFilter["sortOrder"];
	bySeries: boolean;
	onlyIncluded: boolean;
	sourceShelfId?: string | null;
	draftSourceFeeds?: SourceFeedRef[];
}): BookGridFilter =>
	pageGridFilter({
		view: shown,
		text: query,
		members,
		layer: layered
			? {
					view: { ...layerView(layer, sortOrder), query: "" },
					text: layerQuery,
				}
			: null,
		bySeries,
		onlyIncluded,
		sourceShelfId,
		draftSourceFeeds,
	});

/** The shelf as it is, before the layer laid over it narrows the grid. */
export const shelfOnlyFilter = ({
	shown,
	members,
	bySeries,
	onlyIncluded,
	sourceShelfId = null,
	draftSourceFeeds = [],
}: {
	shown: ShownView;
	members: ShelfMembers;
	bySeries: boolean;
	onlyIncluded: boolean;
	sourceShelfId?: string | null;
	draftSourceFeeds?: SourceFeedRef[];
}): BookGridFilter =>
	pageGridFilter({
		view: shown,
		text: shown.query,
		members,
		bySeries,
		onlyIncluded,
		sourceShelfId,
		draftSourceFeeds,
	});

/** The grid query for the page's place alone, before filters or search. */
export const placeOnlyFilter = (
	place: RoutePlace | undefined,
): BookGridFilter => ({
	...ALL_BOOKS_FILTER,
	authorIds: place?.kind === "author" ? [place.id] : [],
	seriesIds: place?.kind === "series" ? [place.id] : [],
	tagIds: place?.kind === "tag" ? [place.id] : [],
	publisherIds: place?.kind === "publisher" ? [place.id] : [],
});

/** The search text the empty state names: the layer's while it narrows a shelf. */
export const pageSearchText = ({
	shelfShown,
	layered,
	layerQuery,
	baseQuery,
}: {
	shelfShown: ShownView | null;
	layered: boolean;
	layerQuery: string;
	baseQuery: string;
}): string => (shelfShown !== null && layered ? layerQuery : baseQuery).trim();
