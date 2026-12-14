import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/tags/$tagId")({
	component: TagBooks,
	validateSearch: parseBookPageSearch,
});

function TagBooks() {
	const params = useParams({ from: "/tags/$tagId" });
	const search = useSearch({ from: "/tags/$tagId" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.tag}
			params={params}
			search={search}
		/>
	);
}
