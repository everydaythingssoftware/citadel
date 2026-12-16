import { createFileRoute, redirect } from "@tanstack/react-router";
import { placeNavigation } from "@/lib/navigation/place-navigation";
import { addressOf, legacyPlaceRoute } from "@/lib/navigation/place-routes";
import type { BookRouteFilters } from "@/lib/shelves";

export const Route = createFileRoute("/_books/")({
	// Lists, every value of which must match. All Books has no place: an
	// address that names one (a `scope`, or an `author_id`-style value from
	// before lists) moves to the place's own page.
	validateSearch: (search: Record<string, unknown>): BookRouteFilters =>
		legacyPlaceRoute(search),
	beforeLoad: ({ search }) => {
		const address = addressOf(search);
		if (address.place.isSome)
			throw redirect({
				...placeNavigation(address.place.value, address.search),
				replace: true,
			});
	},
});
