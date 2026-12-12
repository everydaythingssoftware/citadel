import type { LibraryBook } from "@/bindings";
import { formatAuthorList } from "@/lib/authors";
import { formatSeriesIndex } from "@/lib/series";

/** What a screen reader says for a book in the library, in either view. */
export const bookOptionLabel = (book: LibraryBook): string => {
	const authors = formatAuthorList(book.author_list);
	return [
		book.title,
		authors,
		book.series !== null && seriesLead(book).toLowerCase() + book.series,
		book.is_read && "finished",
	]
		.filter(Boolean)
		.join(", ");
};

/** "Dune Saga, book 2", or the series alone when it has no number. */
export const bookSeriesText = (book: LibraryBook): string | null => {
	if (book.series === null) return null;
	return book.series_index !== null
		? `${book.series}, book ${formatSeriesIndex(book.series_index)}`
		: book.series;
};

/** "Book 2 of " or "Part of ", before a series' name. */
export const seriesLead = (book: LibraryBook): string =>
	book.series_index !== null
		? `Book ${formatSeriesIndex(book.series_index)} of `
		: "Part of ";
