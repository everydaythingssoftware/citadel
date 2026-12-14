import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/authors/$authorId")({
	component: AuthorBooks,
	validateSearch: parseBookPageSearch,
});

function AuthorBooks() {
	const params = useParams({ from: "/authors/$authorId" });
	const search = useSearch({ from: "/authors/$authorId" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.author}
			params={params}
			search={search}
		/>
	);
}
