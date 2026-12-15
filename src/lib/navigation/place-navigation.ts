import type { BookRouteFilters, RoutePlace } from "@/lib/shelves";
import { addressOf } from "./place-routes";

/**
 * Router options that open a place's own page, with filters over it. The
 * place's id is the path's one segment, as the router's params carry it.
 */
export const placeNavigation = (
	place: RoutePlace,
	search: BookRouteFilters = {},
) => {
	switch (place.kind) {
		case "author":
			return {
				to: "/authors/$authorId",
				params: { authorId: place.id },
				search,
			} as const;
		case "series":
			return {
				to: "/series/$seriesId",
				params: { seriesId: String(place.id) },
				search,
			} as const;
		case "tag":
			return {
				to: "/tags/$tagId",
				params: { tagId: String(place.id) },
				search,
			} as const;
		case "publisher":
			return {
				to: "/publishers/$publisherId",
				params: { publisherId: String(place.id) },
				search,
			} as const;
	}
};

/** Router options for a route: its place's page, or All Books, filtered. */
export const routeNavigation = (route: BookRouteFilters) => {
	const address = addressOf(route);
	return address.place.isSome
		? placeNavigation(address.place.value, address.search)
		: ({ to: "/", search: address.search } as const);
};
