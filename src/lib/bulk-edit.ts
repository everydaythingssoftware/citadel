import type { BookUpdate, LibraryBook } from "@/bindings";

/** What the bulk Edit… dialog changes on every selected book. */
export const KEEP = "keep";
export const CLEAR = "clear";

export interface BulkEdit {
	/** Tags every book gains. */
	addTags: string[];
	/** Tags every book loses. */
	removeTags: string[];
	/** Each book's series as is, none, or this one for all. */
	series: typeof KEEP | typeof CLEAR | { name: string };
	/** Each book's language as is, none, or this code for all. */
	language: typeof KEEP | typeof CLEAR | { code: string };
}

export const NO_BULK_EDIT: BulkEdit = {
	addTags: [],
	removeTags: [],
	series: KEEP,
	language: KEEP,
};

const sameTag = (a: string, b: string) =>
	a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** Whether applying the edit would change anything at all. */
export const bulkEditChanges = (edit: BulkEdit): boolean =>
	edit.addTags.length > 0 ||
	edit.removeTags.length > 0 ||
	(typeof edit.series === "object"
		? edit.series.name.trim().length > 0
		: edit.series === CLEAR) ||
	edit.language !== KEEP;

/** Every tag the books have, once, by name: the ones Edit… can remove. */
export const tagsOfBooks = (books: readonly LibraryBook[]): string[] => {
	const tags: string[] = [];
	for (const book of books)
		for (const tag of book.tag_list)
			if (!tags.some((known) => sameTag(known, tag))) tags.push(tag);
	return tags.sort((a, b) => a.localeCompare(b));
};

const NO_CHANGE: BookUpdate = {
	author_id_list: null,
	tag_list: null,
	title: null,
	timestamp: null,
	publication_date: null,
	is_read: null,
	description: null,
	series: null,
	series_index: null,
	language_list: null,
};

const sameList = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * The update that applies the edit to one book, or none when the book
 * already has it: its tags with the added ones and without the removed
 * ones, its series and language replaced when asked.
 */
export const bookUpdateFor = (
	book: LibraryBook,
	edit: BulkEdit,
): BookUpdate | null => {
	const kept = book.tag_list.filter(
		(tag) => !edit.removeTags.some((removed) => sameTag(removed, tag)),
	);
	const tags = [
		...kept,
		...edit.addTags.filter((added) => !kept.some((tag) => sameTag(tag, added))),
	];
	const tagList = sameList(tags, book.tag_list) ? null : tags;
	const series =
		edit.series === KEEP
			? null
			: edit.series === CLEAR
				? book.series === null
					? null
					: ""
				: edit.series.name.trim().length === 0 ||
						edit.series.name.trim() === book.series
					? null
					: edit.series.name.trim();
	const languages =
		edit.language === KEEP
			? null
			: edit.language === CLEAR
				? []
				: [edit.language.code];
	const languageList =
		languages === null || sameList(languages, book.language_list)
			? null
			: languages;
	if (tagList === null && series === null && languageList === null) return null;
	return {
		...NO_CHANGE,
		tag_list: tagList,
		series,
		language_list: languageList,
	};
};

/** The updates for every book the edit changes. */
export const bulkUpdates = (
	books: readonly LibraryBook[],
	edit: BulkEdit,
): { id: string; update: BookUpdate }[] =>
	books.flatMap((book) => {
		const update = bookUpdateFor(book, edit);
		return update === null ? [] : [{ id: book.id, update }];
	});
