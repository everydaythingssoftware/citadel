import { createFileRoute, redirect } from "@tanstack/react-router";
import { PlaceBooks } from "@/components/pages/PlaceBooks";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A series' own page: its books, with filters over them. */
export const Route = createFileRoute("/series_/$seriesId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("series", params.seriesId).isSome)
			throw redirect({ to: "/series", replace: true });
	},
	component: SeriesPage,
});

function SeriesPage() {
	const { seriesId } = Route.useParams();
	const filters = Route.useSearch();
	const place = placeFromParam("series", seriesId);
	return place.isSome ? (
		<PlaceBooks place={place.value} filters={filters} />
	) : null;
}
