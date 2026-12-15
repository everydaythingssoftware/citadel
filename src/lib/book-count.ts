const numberFormat = new Intl.NumberFormat();

/** "1,204", grouped the reader's way. */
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
