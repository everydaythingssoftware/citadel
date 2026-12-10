import { createFileRoute, useSearch } from "@tanstack/react-router";
import { Books } from "@/components/pages/Books";
import { type BookRouteFilters, routeFiltersFromSearch } from "@/lib/shelves";

export const Route = createFileRoute("/")({
	component: Index,
	// Lists, every value of which must match; single `author_id`-style
	// values from links made before lists still open.
	validateSearch: (search: Record<string, unknown>): BookRouteFilters =>
		routeFiltersFromSearch(search),
});

function Index() {
	const route = useSearch({ from: "/" });
	return <Books route={route} />;
}
