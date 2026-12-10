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
	FirstInSeries: "First in a series",
	InSeries: "In a series",
	Standalone: "Not in a series",
};

const unread = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption => ({
	key: "unread",
	label: "Unread",
	count: facets?.unread ?? null,
	on: active.hideRead,
	toggle: { kind: "unread" },
});

const read = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption => ({
	key: "read",
	label: "Read",
	count: facets?.read ?? null,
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
 * leave. Tags are the most used ones; any other comes from the find field.
 * Authors are places, reached the same way, so they are not filters here.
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
			options: (facets?.languages ?? []).map(({ value, count }) =>
				languageOption(active, value, count),
			),
		},
		{
			heading: "Format",
			options: (facets?.formats ?? []).map(({ value, count }) =>
				formatOption(active, value, count),
			),
		},
		{
			heading: "Tags",
			options: (facets?.tags ?? []).map(({ id, name, count }) => ({
				key: `tag:${id}`,
				label: name,
				count,
				on: active.tagId === id,
				toggle: { kind: "tag", id },
			})),
		},
	];
	return sections.filter(
		(section) =>
			section.options.length > 1 || section.options.some((option) => option.on),
	);
};

/**
 * The chips beside the find field: every filter that is on, then the quick
 * ones, Unread and the library's second language (its first is most books,
 * so filtering by it leaves nearly everything). Tags show as the route's
 * chips, so they are left out here.
 */
export const findRowChips = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption[] => {
	const secondLanguage = facets?.languages[1];
	const quick: FilterOption[] = [
		unread(facets, active),
		...(secondLanguage === undefined
			? []
			: [languageOption(active, secondLanguage.value, secondLanguage.count)]),
	];
	const on: FilterOption[] = [
		...(active.readState === "Read" ? [read(facets, active)] : []),
		...(active.sequence === null
			? []
			: [sequenceOption(facets, active, active.sequence)]),
		...(active.language === null || active.language === secondLanguage?.value
			? []
			: [
					languageOption(
						active,
						active.language,
						facets?.languages.find((entry) => entry.value === active.language)
							?.count ?? null,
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
	return [...on, ...quick];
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
