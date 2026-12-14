import { createFileRoute, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/")({
	component: AllBooks,
	validateSearch: parseBookPageSearch,
});

const NO_PARAMS = {};

function AllBooks() {
	const search = useSearch({ from: "/" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.allBooks}
			params={NO_PARAMS}
			search={search}
		/>
	);
}
