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
import { shelfIdAtPath, shelfRouteState } from "@/lib/navigation/shelf-routes";
import { routePlace } from "@/lib/shelves";
import { useShelves } from "@/stores/shelves/store";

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
	const shelvesLoaded = useShelves((s) => s.loaded);
	const shelfIds = useShelves((s) =>
		s.shelves.map((shelf) => shelf.id).join("\u0000"),
	);
	const shelfState = shelfRouteState(
		shelfId,
		shelvesLoaded,
		shelfIds.length === 0 ? [] : shelfIds.split("\u0000"),
	);
	useEffect(() => {
		if (shelfState === "missing") {
			void navigate({ to: "/", replace: true });
		}
	}, [shelfState, navigate]);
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
	if (shelfState === "waiting" || shelfState === "missing") return null;
	return <Books route={route} shelfId={shelfId} />;
}
