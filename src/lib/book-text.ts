import type { LibraryBook } from "@/bindings";
import { formatAuthorList } from "@/lib/authors";
import { formatSeriesIndex } from "@/lib/series";

/** What a screen reader says for a book in the library, in either view. */
export const bookOptionLabel = (book: LibraryBook): string => {
	const authors = formatAuthorList(book.author_list);
	const parts = [
		book.title,
		authors || null,
		book.series !== null ? seriesLead(book).toLowerCase() + book.series : null,
		book.is_read ? "finished" : null,
	];
	return parts.filter((part): part is string => part !== null).join(", ");
};

/** "Dune Saga, book 2", or the series alone when it has no number. */
export const bookSeriesText = (book: LibraryBook): string | null => {
	if (book.series === null) return null;
	return book.series_index !== null
		? `${book.series}, book ${formatSeriesIndex(book.series_index)}`
		: book.series;
};

const ADDED_DATE = new Intl.DateTimeFormat(undefined, {
	day: "numeric",
	month: "short",
	year: "numeric",
});

/** "Book 2 of " or "Part of ", before a series' name. */
export const seriesLead = (book: LibraryBook): string =>
	book.series_index !== null
		? `Book ${formatSeriesIndex(book.series_index)} of `
		: "Part of ";

/** "12 Mar 2025" in the reader's locale; null for an unreadable date. */
export const formatAddedDate = (iso: string): string | null => {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : ADDED_DATE.format(date);
};
