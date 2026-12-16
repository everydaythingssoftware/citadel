import type {
	BookListField,
	FilterValue as ApiFilterValue,
	FilterValuePage,
	LibraryBookQuery,
} from "@/bindings";
import { type BookGridFilter, toBookQuery } from "@/lib/book-page-cache";
import type { FilterPath } from "@/lib/filter-expression";
import {
	type FilterOptionEntry,
	type FilterValue,
	LIST_FIELDS,
	type ListField,
	NO_VALUE,
	NO_VALUE_LABEL,
	type PlaceValue,
} from "@/lib/filter-conditions";
import { none, type Option, some } from "@/lib/option";
import { matchRank } from "@/lib/suggestions";

/**
 * The Filter menu's values, scoped to the books a page shows: which
 * request to send, and how to read what comes back.
 */

export const BOOK_LIST_FIELD: Record<ListField, BookListField> = {
	authors: "Authors",
	series: "Series",
	tags: "Tags",
	publishers: "Publishers",
	languages: "Languages",
	formats: "Formats",
};

const LIST_FIELD_OF = Object.fromEntries(
	LIST_FIELDS.map((field) => [BOOK_LIST_FIELD[field], field]),
) as Record<BookListField, ListField>;

export const listFieldOf = (field: BookListField): ListField =>
	LIST_FIELD_OF[field];

/**
 * Names learned from `listFilterValues` responses, keyed by field and
 * value id. Keeps chip labels instant (e.g. "Fantasy", never falling back
 * to "Tag") even before `loadTags()` / `loadAuthors()` finishes.
 */
const rememberedValues: Record<ListField, Map<string, string>> = {
	authors: new Map(),
	series: new Map(),
	tags: new Map(),
	publishers: new Map(),
	languages: new Map(),
	formats: new Map(),
};

/** Records value names returned by `listFilterValues`; returns true if any changed. */
export const rememberFilterValues = (
	field: ListField,
	values: readonly ApiFilterValue[],
): boolean => {
	const map = rememberedValues[field];
	let changed = false;
	for (const entry of values) {
		const key = String(entry.value);
		const label = field === "formats" ? key.toUpperCase() : entry.name;
		if (map.get(key) !== label) {
			map.set(key, label);
			changed = true;
		}
	}
	return changed;
};

/** Previously seen display name for a filter value, if any. */
export const knownFilterValueName = (
	field: ListField,
	value: FilterValue,
): string | undefined => rememberedValues[field].get(String(value));

/**
 * The books whose values the menu offers: the page's own grid query, so
 * an author's page, a shelf with its added and left-out books, chips and
 * the find text all scope it. Order and paging don't change which books
 * match, so they are fixed: one scope, one key.
 */
export const filterScope = (filter: BookGridFilter): LibraryBookQuery => ({
	...toBookQuery(filter, 0),
	sort: "TitleAsc",
	limit: null,
	offset: 0,
});

/**
 * Stands for the values in view: a new scope, or a write to the library
 * (a new generation), lists them again.
 */
export const scopeKey = (scope: LibraryBookQuery, generation: number): string =>
	JSON.stringify([scope, generation]);

/** The scope path a picker opened with, frozen for its lifetime. */
export interface PickerScope {
	readonly at: FilterPath | null;
	readonly atKey: string | null;
}

export const pickerScope = (at: FilterPath | null): PickerScope => ({
	at,
	atKey: at === null ? null : JSON.stringify(at),
});

export const pickerAnswerKey = (
	valuesKey: string,
	field: string,
	search: string | null,
	scope: PickerScope,
): string => JSON.stringify([valuesKey, field, search, scope.atKey]);

/** How long typing rests before the menu or a picker searches the server. */
export const SEARCH_DELAY_MS = 120;

/**
 * The search a field sends for what is typed; none lists from the start.
 * Every field searches on the server, languages by name or code.
 */
export const serverSearch = (typed: string): string | null => {
	const trimmed = typed.trim();
	return trimmed.length > 0 ? trimmed : null;
};

/**
 * A page of values as the menu names them, less the page's own place: an
 * author's page lists their co-authors, not the author it is about. None
 * comes first when a book in scope has no value in the field and what is
 * typed starts it; never in the place's own field, which every book on
 * the page has.
 */
export const optionEntries = (
	field: ListField,
	page: FilterValuePage,
	place: PlaceValue | null,
	search: string | null = null,
): FilterOptionEntry[] => {
	const needle = search?.trim().toLowerCase() ?? "";
	const noValue =
		page.has_empty === true &&
		place?.field !== field &&
		(needle.length === 0 || (matchRank(NO_VALUE_LABEL, needle) ?? 2) < 2)
			? [{ value: NO_VALUE, label: NO_VALUE_LABEL }]
			: [];
	return [
		...noValue,
		...page.values
			.filter(
				(entry) =>
					!(
						place !== null &&
						place.field === field &&
						place.value === entry.value
					),
			)
			.map((entry) => ({
				value: entry.value,
				label:
					field === "formats" ? String(entry.value).toUpperCase() : entry.name,
			})),
	];
};

/**
 * The value fields the menu offers: those with values among the books in
 * view. The place's own field shows only when it has values besides the
 * place (`placeValues`, a short page of that field's values).
 */
export const fieldsInScope = (
	fields: readonly BookListField[],
	place: PlaceValue | null,
	placeValues: FilterValuePage | null,
): ListField[] =>
	fields
		.map(listFieldOf)
		.filter(
			(field) =>
				place === null ||
				place.field !== field ||
				(placeValues?.values ?? []).some(
					(entry) => entry.value !== place.value,
				),
		);

/**
 * Wraps a load so only the latest call's answer comes through: an earlier
 * call still in flight when a later one starts answers none, and so does
 * its failure. Typing fast never shows an older search's values over a
 * newer one's.
 */
export const latestOnly = <TArgs extends unknown[], TResult>(
	load: (...args: TArgs) => Promise<TResult>,
): ((...args: TArgs) => Promise<Option<TResult>>) => {
	let latest = 0;
	return async (...args) => {
		latest += 1;
		const call = latest;
		try {
			const result = await load(...args);
			return call === latest ? some(result) : none();
		} catch (error) {
			if (call !== latest) return none();
			throw error;
		}
	};
};
