import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/shelves/$shelfId")({
	component: ShelfBooks,
	validateSearch: parseBookPageSearch,
});

function ShelfBooks() {
	const params = useParams({ from: "/shelves/$shelfId" });
	const search = useSearch({ from: "/shelves/$shelfId" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.shelf}
			params={params}
			search={search}
		/>
	);
}
