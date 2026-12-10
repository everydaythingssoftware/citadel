const numberFormat = new Intl.NumberFormat("en-US");

export const formatCount = (count: number): string =>
	numberFormat.format(count);

/** "1 book", "2 books", "1,204 books". */
export const pluralize = (
	count: number,
	singular: string,
	plural = `${singular}s`,
): string => `${formatCount(count)} ${count === 1 ? singular : plural}`;

/** "Book" or "2 Books", for title-case menu items. */
export const booksTitle = (count: number): string =>
	count === 1 ? "Book" : `${formatCount(count)} Books`;

export interface FindRowCount {
	loading: boolean;
	/** Books the page shows; null until known. */
	total: number | null;
	/** Books in the page's place before filtering: the library, an author,
	 * a series. Null until known. */
	of: number | null;
	/** Whether a filter or a search narrows the page. */
	narrowed: boolean;
	selectedCount: number;
}

/**
 * The quiet count at the end of the find row: "3 selected" while choosing
 * books, "8 of 60" while a filter or search narrows the page, and nothing
 * otherwise, as the page's title already says what it shows.
 */
export const findRowCount = ({
	loading,
	total,
	of,
	narrowed,
	selectedCount,
}: FindRowCount): string | null => {
	if (selectedCount > 1) return `${formatCount(selectedCount)} selected`;
	if (!narrowed || loading || total === null) return null;
	return of === null || of < total
		? pluralize(total, "book")
		: `${formatCount(total)} of ${formatCount(of)}`;
};
