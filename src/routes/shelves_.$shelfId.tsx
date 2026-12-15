import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Books } from "@/components/pages/Books";
import { placeSearch } from "@/lib/navigation/place-routes";
import { useSettings } from "@/stores/settings/store";

/** A shelf's own page: its identity in the path, its View filters in search. */
export const Route = createFileRoute("/shelves_/$shelfId")({
	validateSearch: placeSearch,
	component: ShelfPage,
});

function ShelfPage() {
	const { shelfId } = Route.useParams();
	const filters = Route.useSearch();
	const navigate = useNavigate();
	const hydrated = useSettings((s) => s.hydrated);
	const exists = useSettings((s) =>
		s.smartShelves.some((shelf) => shelf.id === shelfId),
	);
	useEffect(() => {
		if (hydrated && !exists) void navigate({ to: "/", replace: true });
	}, [hydrated, exists, navigate]);
	if (!exists) return null;
	return <Books shelfId={shelfId} route={filters} />;
}
