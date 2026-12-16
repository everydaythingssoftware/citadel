import { createFileRoute } from "@tanstack/react-router";
import { placeSearch } from "@/lib/navigation/place-routes";

/** A shelf's own page: its identity in the path, its View filters in search. */
export const Route = createFileRoute("/_books/shelves_/$shelfId")({
	validateSearch: placeSearch,
});
