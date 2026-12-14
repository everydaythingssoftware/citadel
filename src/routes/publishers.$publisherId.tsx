import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/publishers/$publisherId")({
	component: PublisherBooks,
	validateSearch: parseBookPageSearch,
});

function PublisherBooks() {
	const params = useParams({ from: "/publishers/$publisherId" });
	const search = useSearch({ from: "/publishers/$publisherId" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.publisher}
			params={params}
			search={search}
		/>
	);
}
