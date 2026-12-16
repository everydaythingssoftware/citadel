import { createFileRoute, redirect } from "@tanstack/react-router";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A tag's own page: its books, with filters over them. */
export const Route = createFileRoute("/_books/tags_/$tagId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("tags", params.tagId).isSome)
			throw redirect({ to: "/tags", replace: true });
	},
});
