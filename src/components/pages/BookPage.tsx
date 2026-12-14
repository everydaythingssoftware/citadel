import type { BookPageMatch, BookPageSearch } from "@/lib/book-page";
import { useShowingPage } from "@/lib/hooks/use-showing-page";
import { Books, UnavailableBooks } from "./Books";

interface BookPageProps {
	/** What the URL says the page is about. */
	match: BookPageMatch;
	/** The page's search params: what the viewer added to it. */
	search: BookPageSearch;
}

/**
 * What a book page shows: its books, or why it can't show them. The page
 * stays mounted while the place and its search change, so the grid below it
 * keeps its measured layout and its scroll between one book page and the
 * next.
 */
export const BookPage = ({ match, search }: BookPageProps) => {
	switch (match.kind) {
		case "none":
			return null;
		case "invalid":
			return <UnavailableBooks what={match.subject} />;
		case "page":
			return <Books place={match.place} search={search} />;
	}
};

/**
 * The app's one book page, read from the router's innermost match. It lives
 * above the routes rather than in each book route so that going from one
 * subject, shelf or All Books to another is a change of props, not a
 * remount: the same grid keeps its row measurements, and with the page's
 * books kept by the library store, the arriving page paints complete in its
 * first frame.
 */
export const BookPageHost = () => {
	const { bookPage, search } = useShowingPage();
	return <BookPage match={bookPage} search={search} />;
};
