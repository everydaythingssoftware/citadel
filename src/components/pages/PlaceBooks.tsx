import { useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import {
	PLACE_KIND_FIELD,
	routeWithPlace,
} from "@/lib/navigation/place-routes";
import type { BookRouteFilters, RoutePlace } from "@/lib/shelves";
import { Books } from "./Books";

interface PlaceBooksProps {
	place: RoutePlace;
	/** The address's filters, over the place. */
	filters: BookRouteFilters;
}

/** An author's, series', tag's or publisher's own page. */
export const PlaceBooks = ({ place, filters }: PlaceBooksProps) => {
	const key = JSON.stringify([place, filters]);
	const route = useMemo(() => {
		const [shown, over] = JSON.parse(key) as [RoutePlace, BookRouteFilters];
		return routeWithPlace(shown, over);
	}, [key]);
	// The id belongs to the library the page was opened in: switching
	// libraries goes back to the list the place came from.
	const navigate = useNavigate();
	const section = PLACE_KIND_FIELD[place.kind];
	useOnLibraryFlip(
		useCallback(() => {
			void navigate({ to: `/${section}`, replace: true });
		}, [navigate, section]),
	);
	return <Books route={route} />;
};
