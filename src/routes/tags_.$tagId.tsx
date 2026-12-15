import { createFileRoute, redirect } from "@tanstack/react-router";
import { PlaceBooks } from "@/components/pages/PlaceBooks";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A tag's own page: its books, with filters over them. */
export const Route = createFileRoute("/tags_/$tagId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("tags", params.tagId).isSome)
			throw redirect({ to: "/tags", replace: true });
	},
	component: TagPage,
});

function TagPage() {
	const { tagId } = Route.useParams();
	const filters = Route.useSearch();
	const place = placeFromParam("tags", tagId);
	return place.isSome ? (
		<PlaceBooks place={place.value} filters={filters} />
	) : null;
}
