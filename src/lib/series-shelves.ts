import type { LibraryAuthor, LibraryBook } from "@/bindings";

export interface SeriesShelf {
	key: string;
	/** The series' name; null for the books in no series. */
	series: string | null;
	/** The books, in series order. */
	books: LibraryBook[];
}

const compareInSeries = (a: LibraryBook, b: LibraryBook): number => {
	const indexA = a.series_index ?? Number.POSITIVE_INFINITY;
	const indexB = b.series_index ?? Number.POSITIVE_INFINITY;
	if (indexA !== indexB) return indexA - indexB;
	return titleKey(a).localeCompare(titleKey(b));
};

const titleKey = (book: LibraryBook): string =>
	book.sortable_title ?? book.title;

/** "3", or "2.5": how a book's place in its series reads. */
export const seriesNumber = (index: number | null): string | null =>
	index === null ? null : String(index);

/**
 * An author's books as shelves, one per series in name order, then the
 * books in no series by title.
 */
export const seriesShelves = (books: LibraryBook[]): SeriesShelf[] => {
	const bySeries = new Map<string, LibraryBook[]>();
	const standalone: LibraryBook[] = [];
	for (const book of books) {
		if (book.series === null || book.series === "") standalone.push(book);
		else
			bySeries.set(book.series, [...(bySeries.get(book.series) ?? []), book]);
	}
	const shelves: SeriesShelf[] = [...bySeries.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([series, members]) => ({
			key: `series:${series}`,
			series,
			books: [...members].sort(compareInSeries),
		}));
	if (standalone.length > 0) {
		const sorted = [...standalone].sort((a, b) =>
			titleKey(a).localeCompare(titleKey(b)),
		);
		shelves.push({ key: "standalone", series: null, books: sorted });
	}
	return shelves;
};

/** Who wrote a series: each author of its books once, most books first. */
export const seriesAuthors = (books: LibraryBook[]): LibraryAuthor[] => {
	const counted = new Map<string, { author: LibraryAuthor; books: number }>();
	for (const book of books)
		for (const author of book.author_list) {
			const entry = counted.get(author.id);
			counted.set(author.id, { author, books: (entry?.books ?? 0) + 1 });
		}
	return [...counted.values()]
		.sort((a, b) => b.books - a.books)
		.map((entry) => entry.author);
};
