import type { LibraryBook } from "@/bindings";
import { formatAuthorList } from "@/lib/authors";
import { formatSeriesIndex } from "@/lib/series";

/** What a screen reader says for a book in the library, in either view. */
export const bookOptionLabel = (book: LibraryBook): string => {
	const authors = formatAuthorList(book.author_list);
	const name = authors ? `${book.title}, ${authors}` : book.title;
	return book.is_read ? `${name}, finished` : name;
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

/** A list row's second line: the authors, then the series when there's room. */
export const listRowByline = (book: LibraryBook, withSeries: boolean): string =>
	[formatAuthorList(book.author_list), withSeries ? bookSeriesText(book) : null]
		.filter((part): part is string => Boolean(part))
		.join(" · ");

/** "12 Mar 2025" in the reader's locale; null for an unreadable date. */
export const formatAddedDate = (iso: string): string | null => {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : ADDED_DATE.format(date);
};
