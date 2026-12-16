import { createFileRoute, redirect } from "@tanstack/react-router";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** An author's own page: their books, with filters over them. */
export const Route = createFileRoute("/_books/authors_/$authorId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("authors", params.authorId).isSome)
			throw redirect({ to: "/authors", replace: true });
	},
});
