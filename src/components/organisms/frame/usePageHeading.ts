import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { useOpenShelf } from "@/lib/hooks/use-open-shelf";
import { type Heading, headingFor } from "@/lib/navigation/location";
import { routeFiltersFromSearch } from "@/lib/shelves";
import {
	useAuthors,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";

/**
 * The page's name and the section it sits in, from where the window is. An
 * open shelf names the page, as a playlist names its own.
 */
export const usePageHeading = (): Heading => {
	const openShelf = useOpenShelf();
	const { location } = useRouterState();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	const shelfName = openShelf.isSome ? openShelf.value.shelf.name : null;
	return useMemo(() => {
		const heading = headingFor(
			location.pathname,
			routeFiltersFromSearch(location.search),
			{ authors, series, tags, publishers },
		);
		return shelfName === null ? heading : { ...heading, title: shelfName };
	}, [
		location.pathname,
		location.search,
		authors,
		series,
		tags,
		publishers,
		shelfName,
	]);
};
