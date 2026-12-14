import { useRef } from "react";
import {
	type BookPageSearch,
	bookPageMatch,
	parseBookPageSearch,
	placePathname,
	sameSearch,
} from "@/lib/book-page";
import { Books, UnavailableBooks } from "./Books";

interface BookPageProps {
	/** The id of the route that is rendering: one of `BOOK_PAGE_ROUTE_ID`. */
	routeId: string;
	/** That route's path params, as the router gives them. */
	params: Readonly<Record<string, unknown>>;
	search: BookPageSearch;
}

/**
 * What each of the six book-page routes renders. Each place gets its own
 * `Books`: going from one author to another is a new page, with an empty
 * search field, its own scroll position and its own selection, exactly as
 * going from All Books to an author is. Within one place the page stays
 * mounted while its search params change.
 */
export const BookPage = ({ routeId, params, search }: BookPageProps) => {
	// The router's search for a match keeps keys its validator dropped, and
	// may be a new object for the same search. The page's view, and with it
	// the book query, is derived from this object: it is read clean, and an
	// equal search stays the same object.
	const searchRef = useRef<BookPageSearch | null>(null);
	if (searchRef.current === null || !sameSearch(searchRef.current, search))
		searchRef.current = parseBookPageSearch(search);
	const shownSearch = searchRef.current;
	// The same goes for the place: a new params object for the same path
	// must not look like a new page.
	const read = bookPageMatch(routeId, params);
	const matchRef = useRef(read);
	if (JSON.stringify(matchRef.current) !== JSON.stringify(read))
		matchRef.current = read;
	const match = matchRef.current;
	switch (match.kind) {
		case "none":
			return null;
		case "invalid":
			return <UnavailableBooks what={match.subject} />;
		case "page":
			return (
				<Books
					key={placePathname(match.place)}
					place={match.place}
					search={shownSearch}
				/>
			);
	}
};
