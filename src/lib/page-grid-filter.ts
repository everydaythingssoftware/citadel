import type { BookGridFilter } from "@/lib/book-page-cache";
import type { SourceFeedRef } from "@/bindings";
import type { SmartShelfFilter } from "@/lib/platform/settings/types";
import type { ShelfMembers } from "@/lib/shelf-members";
import {
	type BookRouteFilters,
	ROUTE_FILTER_KINDS,
	routeAnyOf,
	routeEmpty,
	routeExcluded,
	routeNotEmpty,
	routeValues,
	type ShownView,
	shelfHasRules,
} from "@/lib/shelves";

/** The grid filter's lists, from the route's: kept, left out, any of. */
const gridLists = (
	route: BookRouteFilters,
): Pick<
	BookGridFilter,
	| "authorIds"
	| "seriesIds"
	| "tagIds"
	| "publisherIds"
	| "excludedAuthorIds"
	| "excludedSeriesIds"
	| "excludedTagIds"
	| "excludedPublisherIds"
	| "matchAny"
> => ({
	authorIds: routeValues(route, "authors"),
	seriesIds: routeValues(route, "series"),
	tagIds: routeValues(route, "tags"),
	publisherIds: routeValues(route, "publishers"),
	excludedAuthorIds: routeExcluded(route, "authors"),
	excludedSeriesIds: routeExcluded(route, "series"),
	excludedTagIds: routeExcluded(route, "tags"),
	excludedPublisherIds: routeExcluded(route, "publishers"),
	matchAny: (["authors", "series", "tags", "publishers"] as const).filter(
		(kind) => routeAnyOf(route, kind),
	),
});

/** A view's filters and find text as a grid filter, without book lists. */
const viewGridFilter = (
	view: ShownView,
	text: string,
	bySeries: boolean,
): BookGridFilter => {
	const lists = gridLists(view.route);
	const languages = view.languages ?? [];
	const formats = view.formats ?? [];
	return {
		text,
		...lists,
		matchAny: [
			...(lists.matchAny ?? []),
			...(view.viewAnyOf ?? []).filter(
				(field) =>
					(field === "languages" ? languages : formats).length +
						((view.emptyFields ?? []).some((empty) => empty === field)
							? 1
							: 0) >
					1,
			),
		],
		excludedLanguages: view.excludedLanguages ?? [],
		excludedFormats: view.excludedFormats ?? [],
		emptyFields: [
			...ROUTE_FILTER_KINDS.filter((kind) => routeEmpty(view.route, kind)),
			...(view.emptyFields ?? []),
		],
		excludedEmptyFields: [
			...ROUTE_FILTER_KINDS.filter((kind) => routeNotEmpty(view.route, kind)),
			...(view.excludedEmptyFields ?? []),
		],
		hideRead: view.hideRead,
		languages,
		formats,
		sequence: view.sequence ?? null,
		readState: view.readState ?? null,
		rules: view.rules ?? null,
		sortOrder: view.sortOrder,
		bySeries,
	};
};

/**
 * The books page's grid filter: what it shows by its route and view (a
 * shelf's as saved or edited), the find text, and a shelf's books added by
 * hand and left out; then a layer laid over it, which narrows all of that,
 * books added by hand included: one stays only if it matches the layer.
 * The Filter menu lists values from the same books (filter-values).
 */
export const pageGridFilter = ({
	view,
	text,
	members,
	layer = null,
	bySeries,
	shelf = null,
	onlyIncluded,
	sourceShelfId = null,
	draftSourceFeeds = [],
}: {
	view: ShownView;
	/** The find text, as the grid searches it (debounced). */
	text: string;
	members: ShelfMembers;
	/** The open shelf's layer and its find text (debounced), if any. */
	layer?: { view: ShownView; text: string } | null;
	bySeries: boolean;
	/** The open smart shelf's filter as shown, or null off a shelf. */
	shelf?: SmartShelfFilter | null;
	/** Whether the grid shows only hand-added books; detected from `shelf`. */
	onlyIncluded?: boolean;
	/** The open shelf whose linked sources contribute matched books. */
	sourceShelfId?: string | null;
	/** Draft source feeds chosen in Edit Shelf, previewed before Save. */
	draftSourceFeeds?: SourceFeedRef[];
}): BookGridFilter => ({
	...viewGridFilter(view, text, bySeries),
	// A manual shelf with no rules holds only its hand-added books.
	...((onlyIncluded ?? (shelf !== null && !shelfHasRules(shelf)))
		? { onlyIncluded: true }
		: {}),
	// Books added by hand show whatever the rules say.
	includeBookIds: members.included,
	excludeBookIds: members.excluded,
	...(sourceShelfId ? { sourceShelfId } : {}),
	...(draftSourceFeeds.length > 0 ? { draftSourceFeeds } : {}),
	narrow: layer === null ? null : viewGridFilter(layer.view, layer.text, false),
});
