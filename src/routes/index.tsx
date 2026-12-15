import { createFileRoute, redirect, useSearch } from "@tanstack/react-router";
import { Books } from "@/components/pages/Books";
import { placeNavigation } from "@/lib/navigation/place-navigation";
import { addressOf, legacyPlaceRoute } from "@/lib/navigation/place-routes";
import type { BookRouteFilters } from "@/lib/shelves";

export const Route = createFileRoute("/")({
	component: Index,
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

function Index() {
	const route = useSearch({ from: "/" });
	return <Books route={route} />;
}
