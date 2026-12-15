import { createFileRoute, redirect } from "@tanstack/react-router";
import { PlaceBooks } from "@/components/pages/PlaceBooks";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** An author's own page: their books, with filters over them. */
export const Route = createFileRoute("/authors_/$authorId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("authors", params.authorId).isSome)
			throw redirect({ to: "/authors", replace: true });
	},
	component: AuthorPage,
});

function AuthorPage() {
	const { authorId } = Route.useParams();
	const filters = Route.useSearch();
	const place = placeFromParam("authors", authorId);
	return place.isSome ? (
		<PlaceBooks place={place.value} filters={filters} />
	) : null;
}
