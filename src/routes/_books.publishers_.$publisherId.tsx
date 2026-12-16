import { createFileRoute, redirect } from "@tanstack/react-router";
import { placeFromParam, placeSearch } from "@/lib/navigation/place-routes";

/** A publisher's own page: its books, with filters over them. */
export const Route = createFileRoute("/_books/publishers_/$publisherId")({
	validateSearch: placeSearch,
	beforeLoad: ({ params }) => {
		if (!placeFromParam("publishers", params.publisherId).isSome)
			throw redirect({ to: "/publishers", replace: true });
	},
});
