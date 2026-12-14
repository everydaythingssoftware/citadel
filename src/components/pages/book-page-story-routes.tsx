import { type AnyRoute, createRoute } from "@tanstack/react-router";
import {
	BOOK_PAGE_ROUTE_ID,
	bookPageMatch,
	parseBookPageSearch,
} from "@/lib/book-page";
import { BookPage } from "./BookPage";

/**
 * The six book-page routes for a story's memory router, under `root`: the
 * same paths, ids, search parsing and page as the app's route files, so
 * links, the sidebar and the menu commands find the page they expect.
 * Start a story on a page with the history's `initialEntries`, e.g.
 * `/authors/2?tags=[1]`.
 */
export const bookPageStoryRoutes = (root: AnyRoute): AnyRoute[] =>
	Object.values(BOOK_PAGE_ROUTE_ID).map((path) => {
		const route: AnyRoute = createRoute({
			getParentRoute: () => root,
			path,
			validateSearch: parseBookPageSearch,
			component: function StoryBookPage() {
				return (
					<BookPage
						match={bookPageMatch(path, route.useParams())}
						search={route.useSearch()}
					/>
				);
			},
		});
		return route;
	});
