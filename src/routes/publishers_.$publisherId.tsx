import { createFileRoute, redirect } from "@tanstack/react-router";
import { PlaceBooks } from "@/components/pages/PlaceBooks";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A publisher's own page: its books, with filters over them. */
export const Route = createFileRoute("/publishers_/$publisherId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("publishers", params.publisherId).isSome)
			throw redirect({ to: "/publishers", replace: true });
	},
	component: PublisherPage,
});

function PublisherPage() {
	const { publisherId } = Route.useParams();
	const filters = Route.useSearch();
	const place = placeFromParam("publishers", publisherId);
	return place.isSome ? (
		<PlaceBooks place={place.value} filters={filters} />
	) : null;
}
