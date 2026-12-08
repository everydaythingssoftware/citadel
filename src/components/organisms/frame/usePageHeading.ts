import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { type Heading, headingFor } from "@/lib/navigation/location";
import { routeFiltersFromSearch } from "@/lib/shelves";
import {
	useAuthors,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";

/** The page's name and the section it sits in, from where the window is. */
export const usePageHeading = (): Heading => {
	const { location } = useRouterState();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	return useMemo(
		() =>
			headingFor(location.pathname, routeFiltersFromSearch(location.search), {
				authors,
				series,
				tags,
				publishers,
			}),
		[location.pathname, location.search, authors, series, tags, publishers],
	);
};
