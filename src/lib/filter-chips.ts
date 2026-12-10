import type { BookSequence, LibraryBookFacets, ReadState } from "@/bindings";
import { languageNameForCode } from "@/lib/languages";

/**
 * What the page filters by, apart from its place. Languages, formats and
 * tags are lists, and a book must have every one; read state and place in a
 * series are each one choice, since their choices exclude each other.
 */
export interface ActiveFilters {
	hideRead: boolean;
	readState: ReadState | null;
	sequence: BookSequence | null;
	languages: readonly string[];
	formats: readonly string[];
	tagIds: readonly number[];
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
	on: active.languages.includes(value),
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
	on: active.formats.includes(value),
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
	/** A series' own page: where in a series is no question there. */
	seriesPage = false,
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
			// A language that is on stays offered, even once it leaves no
			// books and so drops out of the counts: it must be turned off here.
			options: [
				...(facets?.languages ?? []),
				...active.languages
					.filter(
						(language) =>
							!(facets?.languages ?? []).some(
								(entry) => entry.value === language,
							),
					)
					.map((value) => ({ value, count: 0 })),
			].map(({ value, count }) => languageOption(active, value, count)),
		},
	];
	return sections.filter(
		(section) =>
			(section.options.length > 1 &&
				!(seriesPage && section.heading === "Series")) ||
			section.options.some((option) => option.on),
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

/** The name a filter is counted under, e.g. "language:fra" or "tag:12". */
export const filterKey = (toggle: FilterToggle): string => {
	switch (toggle.kind) {
		case "unread":
		case "read":
			return toggle.kind;
		case "tag":
			return `tag:${toggle.id}`;
		default:
			return `${toggle.kind}:${toggle.value}`;
	}
};

const SEQUENCES: readonly BookSequence[] = [
	"FirstInSeries",
	"InSeries",
	"Standalone",
];

/** The filter a counted name stands for, if it still names one. */
export const filterOfKey = (key: string): FilterToggle | null => {
	if (key === "unread" || key === "read") return { kind: key };
	const at = key.indexOf(":");
	if (at <= 0) return null;
	const kind = key.slice(0, at);
	const value = key.slice(at + 1);
	if (value === "") return null;
	switch (kind) {
		case "sequence":
			return (SEQUENCES as readonly string[]).includes(value)
				? { kind, value: value as BookSequence }
				: null;
		case "language":
		case "format":
			return { kind, value };
		case "tag": {
			const id = Number(value);
			return Number.isInteger(id) ? { kind, id } : null;
		}
		default:
			return null;
	}
};

/** Whether choosing a filter turns it on, rather than off. */
export const turnsOn = (
	toggle: FilterToggle,
	active: ActiveFilters,
): boolean => {
	switch (toggle.kind) {
		case "unread":
			return !active.hideRead;
		case "read":
			return active.readState !== "Read";
		case "sequence":
			return active.sequence !== toggle.value;
		case "language":
			return !active.languages.includes(toggle.value);
		case "format":
			return !active.formats.includes(toggle.value);
		case "tag":
			return !active.tagIds.includes(toggle.id);
	}
};

/** How often each filter has been turned on, by `filterKey`. */
export type FilterUse = Readonly<Record<string, number>>;

/**
 * Filters by how often they have been turned on, most first (ties by name,
 * so the order holds still).
 */
export const rankFilters = (use: FilterUse): string[] =>
	Object.entries(use)
		.filter(([, count]) => count > 0)
		.sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
		.map(([key]) => key);

/** Whether a filter would leave any of the place's books. */
const holdsBooks = (
	toggle: FilterToggle,
	facets: LibraryBookFacets,
): boolean => {
	switch (toggle.kind) {
		case "unread":
			return facets.unread > 0;
		case "read":
			return facets.read > 0;
		case "sequence":
			return (sequenceCount(facets, toggle.value) ?? 0) > 0;
		case "language":
			return facets.languages.some((entry) => entry.value === toggle.value);
		case "format":
			return facets.formats.some((entry) => entry.value === toggle.value);
		case "tag":
			return facets.tags.some((entry) => entry.id === toggle.id);
	}
};

/** How many quick chips sit beside the find field. */
export const QUICK_CHIPS = 2;

/** The quick chips before there is history: Unread, then a second language. */
const defaultQuick = (facets: LibraryBookFacets | null): FilterToggle[] => {
	const language = quickLanguage(facets);
	return [
		{ kind: "unread" },
		...(language === null
			? []
			: [{ kind: "language", value: language } as const]),
	];
};

/**
 * The quick chips: the filters turned on most often that have books in
 * this place, Unread among them like any other; until there is that much
 * history, Unread and the place's second language fill in. `ranked` is
 * taken once per visit (rankFilters), so the chips never change while the
 * filters are being clicked.
 */
export const quickFilters = (
	ranked: readonly string[],
	placeFacets: LibraryBookFacets | null,
	seriesPage = false,
): FilterToggle[] => {
	if (placeFacets === null) return [];
	const fits = (toggle: FilterToggle): boolean =>
		!(seriesPage && toggle.kind === "sequence") &&
		holdsBooks(toggle, placeFacets);
	const candidates: FilterToggle[] = [
		...ranked
			.map(filterOfKey)
			.filter((toggle): toggle is FilterToggle => toggle !== null)
			.filter(fits),
		...defaultQuick(placeFacets),
	];
	return candidates
		.filter(
			(toggle, index) =>
				candidates.findIndex(
					(other) => filterKey(other) === filterKey(toggle),
				) === index,
		)
		.slice(0, QUICK_CHIPS);
};

const tagOption = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
	id: number,
): FilterOption | null => {
	const tag = facets?.tags.find((entry) => entry.id === id);
	return tag === undefined
		? null
		: {
				key: `tag:${id}`,
				label: tag.name,
				count: tag.count,
				on: active.tagIds.includes(id),
				toggle: { kind: "tag", id },
			};
};

/** A filter's chip, with how many books it would leave. */
const optionFor = (
	toggle: FilterToggle,
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
): FilterOption | null => {
	switch (toggle.kind) {
		case "unread":
			return unread(facets, active);
		case "read":
			return read(facets, active);
		case "sequence":
			return sequenceOption(facets, active, toggle.value);
		case "language":
			return languageOption(
				active,
				toggle.value,
				facets === null
					? null
					: (facets.languages.find((entry) => entry.value === toggle.value)
							?.count ?? 0),
			);
		case "format":
			return formatOption(
				active,
				toggle.value,
				facets === null
					? null
					: (facets.formats.find((entry) => entry.value === toggle.value)
							?.count ?? 0),
			);
		case "tag":
			return tagOption(facets, active, toggle.id);
	}
};

/**
 * The chips beside the find field: the quick ones first (quickFilters),
 * each always in its place, on or off; then every other filter that is on.
 * Other tags show as the route's chips, so they are left out.
 */
export const findRowChips = (
	facets: LibraryBookFacets | null,
	active: ActiveFilters,
	quick: readonly FilterToggle[] = defaultQuick(facets),
): FilterOption[] => {
	const quickChips = quick
		.map((toggle) => optionFor(toggle, facets, active))
		.filter((option): option is FilterOption => option !== null);
	const quickKeys = new Set(quickChips.map((option) => option.key));
	const languageCount = (value: string): number | null =>
		facets === null
			? null
			: (facets.languages.find((entry) => entry.value === value)?.count ?? 0);
	const on: FilterOption[] = [
		...(active.hideRead ? [unread(facets, active)] : []),
		...(active.readState === "Read" ? [read(facets, active)] : []),
		...(active.sequence === null
			? []
			: [sequenceOption(facets, active, active.sequence)]),
		...active.languages.map((language) =>
			languageOption(active, language, languageCount(language)),
		),
		...active.formats.map((format) =>
			formatOption(
				active,
				format,
				facets?.formats.find((entry) => entry.value === format)?.count ?? null,
			),
		),
	];
	return [...quickChips, ...on.filter((option) => !quickKeys.has(option.key))];
};

/** How many filters are on, for the Filter button's badge. */
export const filtersOn = (active: ActiveFilters): number =>
	[active.hideRead, active.readState !== null, active.sequence !== null].filter(
		Boolean,
	).length +
	active.languages.length +
	active.formats.length +
	active.tagIds.length;

/** The filters that are on, by name, e.g. "Unread, French". */
export const activeFilterNames = (active: ActiveFilters): string[] =>
	findRowChips(null, active, [])
		.filter((option) => option.on)
		.map((option) => option.label);
