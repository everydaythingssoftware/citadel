import { createFileRoute } from "@tanstack/react-router";
import { parseBookPageSearch } from "@/lib/book-page";

// Rendered by BookPageHost above the routes; see components/pages/BookPage.
export const Route = createFileRoute("/publishers/$publisherId")({
	validateSearch: parseBookPageSearch,
});
