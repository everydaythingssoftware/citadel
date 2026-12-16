import {
	createFileRoute,
	useNavigate,
	useRouterState,
} from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { Books } from "@/components/pages/Books";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import {
	PLACE_KIND_FIELD,
	routeAtLocation,
} from "@/lib/navigation/place-routes";
import { shelfIdAtPath } from "@/lib/navigation/shelf-routes";
import { routePlace } from "@/lib/shelves";
import { useSettings } from "@/stores/settings/store";

/**
 * Shared shell for every page that shows books (All Books, a shelf, or a
 * subject's own page): keeping Books mounted across those routes means
 * switching shelves or places only updates its props, with no remount burst.
 */
export const Route = createFileRoute("/_books")({
	component: BooksLayout,
});

function BooksLayout() {
	const navigate = useNavigate();
	const location = useRouterState({ select: (state) => state.location });
	const shownRoute = routeAtLocation(location.pathname, location.search);
	const route = shownRoute.isSome ? shownRoute.value : {};
	const pathShelf = shelfIdAtPath(location.pathname);
	const shelfId = pathShelf.isSome ? pathShelf.value : undefined;
	const hydrated = useSettings((s) => s.hydrated);
	const shelfExists = useSettings(
		(s) =>
			shelfId === undefined ||
			s.smartShelves.some((shelf) => shelf.id === shelfId),
	);
	useEffect(() => {
		if (shelfId !== undefined && hydrated && !shelfExists) {
			void navigate({ to: "/", replace: true });
		}
	}, [shelfId, hydrated, shelfExists, navigate]);
	const place = routePlace(route);
	const placeListPath =
		place === undefined ? null : `/${PLACE_KIND_FIELD[place.kind]}`;
	useOnLibraryFlip(
		useCallback(() => {
			if (placeListPath !== null) {
				void navigate({ to: placeListPath, replace: true });
			}
		}, [navigate, placeListPath]),
	);
	if (shelfId !== undefined && !shelfExists) return null;
	return <Books route={route} shelfId={shelfId} />;
}
