import type { LibraryBook } from "@/bindings";

/** A place on a series shelf: a book, or a number the library lacks. */
export type SeriesSlot =
	| { kind: "book"; book: LibraryBook; number: string | null }
	| { kind: "gap"; number: number };

export interface SeriesShelf {
	key: string;
	/** The series' name; null for the books in no series. */
	series: string | null;
	/** The books, in series order. */
	books: LibraryBook[];
	/** The books with the numbers they skip, in series order. */
	slots: SeriesSlot[];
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
 * A series' books in order, with a gap for each whole number from 1 to its
 * highest that the library lacks. Only numbered gaps: a 2.5 adds none, and
 * a series without numbers has none.
 */
export const slotsWithGaps = (sorted: LibraryBook[]): SeriesSlot[] => {
	const have = new Set(
		sorted
			.map((book) => book.series_index)
			.filter((index): index is number => index !== null),
	);
	const highest = Math.max(0, ...have);
	const slots: SeriesSlot[] = [];
	let next = 1;
	for (const book of sorted) {
		const index = book.series_index;
		if (index !== null) {
			for (; next < index && next <= highest; next++)
				if (!have.has(next)) slots.push({ kind: "gap", number: next });
			if (Number.isInteger(index)) next = Math.max(next, index + 1);
		}
		slots.push({ kind: "book", book, number: seriesNumber(index) });
	}
	return slots;
};

/** A series' books in order, without gaps: while filters hide some. */
export const plainSlots = (sorted: LibraryBook[]): SeriesSlot[] =>
	sorted.map((book) => ({
		kind: "book",
		book,
		number: seriesNumber(book.series_index),
	}));

/**
 * An author's books as shelves, one per series in name order, then the
 * books in no series by title. Gaps only mean something when nothing is
 * filtered out: pass false while filters are on.
 */
export const seriesShelves = (
	books: LibraryBook[],
	gaps = true,
): SeriesShelf[] => {
	const bySeries = new Map<string, LibraryBook[]>();
	const standalone: LibraryBook[] = [];
	for (const book of books) {
		if (book.series === null || book.series === "") standalone.push(book);
		else
			bySeries.set(book.series, [...(bySeries.get(book.series) ?? []), book]);
	}
	const shelves: SeriesShelf[] = [...bySeries.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([series, members]) => {
			const sorted = [...members].sort(compareInSeries);
			return {
				key: `series:${series}`,
				series,
				books: sorted,
				slots: gaps ? slotsWithGaps(sorted) : plainSlots(sorted),
			};
		});
	if (standalone.length > 0) {
		const sorted = [...standalone].sort((a, b) =>
			titleKey(a).localeCompare(titleKey(b)),
		);
		shelves.push({
			key: "standalone",
			series: null,
			books: sorted,
			slots: sorted.map((book) => ({ kind: "book", book, number: null })),
		});
	}
	return shelves;
};
