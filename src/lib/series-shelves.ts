import type { LibraryBook } from "@/bindings";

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

/** A series' id by its name, for each shelf's See all. */
export const seriesIdLookup = (
	series: readonly { id: number; name: string }[] | null,
): ((name: string) => number | undefined) => {
	const byName = new Map(
		(series ?? []).map(({ id, name }) => [name, id] as const),
	);
	return (name) => byName.get(name);
};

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
