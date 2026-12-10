import type { BookSequence, LibraryBookFacets, ReadState } from "@/bindings";
import { languageNameForCode } from "@/lib/languages";

/** What the page filters by, apart from its place. */
export interface ActiveFilters {
	hideRead: boolean;
	readState: ReadState | null;
	sequence: BookSequence | null;
	language: string | null;
	format: string | null;
	tagId: number | null;
}

/** What turning one filter on or off changes. */
export type FilterToggle =
	| { kind: "unread" }
	| { kind: "read" }
	| { kind: "sequence"; value: BookSequence }
	| { kind: "language"; value: string }
	| { kind: "format"; value: string }
	| { kind: "tag"; id: number };

export interface FilterOption {
	key: string;
	label: string;
	/** Books it would leave with the other filters as they are. */
	count: number | null;
	on: boolean;
	toggle: FilterToggle;
}

export interface FilterSection {
	heading: string;
	options: FilterOption[];
}

const SEQUENCE_LABELS: Record<BookSequence, string> = {
	FirstInSeries: "Start of a series",
	InSeries: "In a series",
	Standalone: "Not in a series",
};

const unread = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption => ({
	key: "unread",
	label: "Unread",
	// With Read on, the count would be 0, but choosing Unread swaps them.
	count: active.readState === "Read" ? null : (facets?.unread ?? null),
	on: active.hideRead,
	toggle: { kind: "unread" },
});

const read = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption => ({
	key: "read",
	label: "Read",
	count: active.hideRead ? null : (facets?.read ?? null),
	on: active.readState === "Read",
	toggle: { kind: "read" },
});

const sequenceCount = (
	facets: LibraryBookFacets | null,
	value: BookSequence,
): number | null =>
	facets === null
		? null
		: value === "FirstInSeries"
			? facets.first_in_series
			: value === "InSeries"
				? facets.in_series
				: facets.standalone;

const sequenceOption = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
	value: BookSequence,
): FilterOption => ({
	key: `sequence:${value}`,
	label: SEQUENCE_LABELS[value],
	count: sequenceCount(facets, value),
	on: active.sequence === value,
	toggle: { kind: "sequence", value },
});

const languageOption = (
	active: ActiveFilters,
	value: string,
	count: number | null,
): FilterOption => ({
	key: `language:${value}`,
	label: languageNameForCode(value),
	count,
	on: active.language === value,
	toggle: { kind: "language", value },
});

const formatOption = (
	active: ActiveFilters,
	value: string,
	count: number | null,
): FilterOption => ({
	key: `format:${value}`,
	label: value.toUpperCase(),
	count,
	on: active.format === value,
	toggle: { kind: "format", value },
});

/**
 * Every filter the Filter popover offers, with how many books each would
 * leave. Tags and authors come from the find field's suggestions, so they
 * are not here.
 */
export const filterSections = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterSection[] => {
	const sections: FilterSection[] = [
		{
			heading: "Read",
			options: [unread(facets, active), read(facets, active)],
		},
		{
			heading: "Series",
			options: (["FirstInSeries", "InSeries", "Standalone"] as const).map(
				(value) => sequenceOption(facets, active, value),
			),
		},
		{
			heading: "Language",
			// The language that is on stays offered, even once it leaves no
			// books and so drops out of the counts: it must be turned off here.
			options: [
				...(facets?.languages ?? []),
				...(active.language !== null &&
				!(facets?.languages ?? []).some(
					(entry) => entry.value === active.language,
				)
					? [{ value: active.language, count: 0 }]
					: []),
			].map(({ value, count }) => languageOption(active, value, count)),
		},
	];
	return sections.filter(
		(section) =>
			section.options.length > 1 || section.options.some((option) => option.on),
	);
};

/** A language earns a quick chip with this many books, and this share. */
const CHIP_MIN_BOOKS = 5;
const CHIP_MIN_SHARE = 0.05;

const worthAChip = (count: number, total: number): boolean =>
	count >= CHIP_MIN_BOOKS && count >= total * CHIP_MIN_SHARE;

/**
 * The language that earns a quick chip: the second most common (the first
 * is most books, so filtering by it leaves nearly everything), when enough
 * books are in it to be a real part of the place, not a stray book or two.
 * Pick it from the place's books before any filter, so it holds still while
 * filters and searches change.
 */
export const quickLanguage = (
	facets: LibraryBookFacets | null,
): string | null => {
	const second = facets?.languages[1];
	return second !== undefined &&
		facets !== null &&
		worthAChip(second.count, facets.total)
		? second.value
		: null;
};

/**
 * The chips beside the find field: the quick ones first, Unread and the
 * quick language, each always in its place, on or off; then every other
 * filter that is on. Tags show as the route's chips, so they are left out.
 */
export const findRowChips = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
	quick: string | null = quickLanguage(facets),
): FilterOption[] => {
	const languageCount = (value: string): number | null =>
		facets === null
			? null
			: (facets.languages.find((entry) => entry.value === value)?.count ?? 0);
	const quickChips: FilterOption[] = [
		unread(facets, active),
		...(quick === null
			? []
			: [languageOption(active, quick, languageCount(quick))]),
	];
	const on: FilterOption[] = [
		...(active.readState === "Read" ? [read(facets, active)] : []),
		...(active.sequence === null
			? []
			: [sequenceOption(facets, active, active.sequence)]),
		...(active.language === null || active.language === quick
			? []
			: [
					languageOption(
						active,
						active.language,
						languageCount(active.language),
					),
				]),
		...(active.format === null
			? []
			: [
					formatOption(
						active,
						active.format,
						facets?.formats.find((entry) => entry.value === active.format)
							?.count ?? null,
					),
				]),
	];
	return [...quickChips, ...on];
};

/** How many filters are on, for the Filter button's badge. */
export const filtersOn = (active: ActiveFilters): number =>
	[
		active.hideRead,
		active.readState !== null,
		active.sequence !== null,
		active.language !== null,
		active.format !== null,
		active.tagId !== null,
	].filter(Boolean).length;

/** The filters that are on, by name, e.g. "Unread, French". */
export const activeFilterNames = (active: ActiveFilters): string[] =>
	findRowChips(null, active, null)
		.filter((option) => option.on)
		.map((option) => option.label);
