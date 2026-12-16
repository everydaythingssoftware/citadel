import { createFileRoute, redirect } from "@tanstack/react-router";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A series' own page: its books, with filters over them. */
export const Route = createFileRoute("/_books/series_/$seriesId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("series", params.seriesId).isSome)
			throw redirect({ to: "/series", replace: true });
	},
});
