import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";
import { BookPage } from "@/components/pages/BookPage";
import { BOOK_PAGE_ROUTE_ID, parseBookPageSearch } from "@/lib/book-page";

export const Route = createFileRoute("/series/$seriesId")({
	component: SeriesBooks,
	validateSearch: parseBookPageSearch,
});

function SeriesBooks() {
	const params = useParams({ from: "/series/$seriesId" });
	const search = useSearch({ from: "/series/$seriesId" });
	return (
		<BookPage
			routeId={BOOK_PAGE_ROUTE_ID.series}
			params={params}
			search={search}
		/>
	);
}
