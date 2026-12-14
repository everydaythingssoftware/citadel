import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { formatDocumentTitle, routeDocumentTitle } from "@/lib/document-title";
import {
	useBookPageFilters,
	useShowingPage,
} from "@/lib/hooks/use-showing-page";
import {
	useAuthors,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";

/**
 * Sets `document.title` for the current view. Passing `undefined` leaves the
 * title untouched so a child view can own it without parent effects clobbering
 * it; passing `null` or an empty string resets it to `"Citadel"`.
 */
export const useDocumentTitle = (
	pageTitle: string | null | undefined,
): void => {
	useEffect(() => {
		if (pageTitle === undefined) return;
		document.title = formatDocumentTitle(pageTitle);
	}, [pageTitle]);
};

/** Keeps `document.title` in sync with the active library route or shelf. */
export const useRouteDocumentTitle = (): void => {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const { bookPage, search } = useShowingPage();
	const { shelf } = useBookPageFilters(
		bookPage.kind === "page" ? bookPage.place : { kind: "allBooks" },
		search,
	);
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	useDocumentTitle(
		routeDocumentTitle(
			pathname,
			bookPage,
			{ authors, series, tags, publishers },
			shelf,
		),
	);
};
