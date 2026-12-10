import type { ContextMenuEntry } from "@/lib/context-menu";
import type { LibraryBookSortOrderKey } from "@/lib/platform/settings/types";

/** What books sort by, each with its two directions, as menu items name them. */
export const SORT_KEYS = {
	title: {
		label: "Title",
		ascending: "nameAz",
		descending: "nameZa",
		ascendingLabel: "A to Z",
		descendingLabel: "Z to A",
	},
	author: {
		label: "Author",
		ascending: "authorAz",
		descending: "authorZa",
		ascendingLabel: "A to Z",
		descendingLabel: "Z to A",
	},
	added: {
		label: "Date Added",
		ascending: "addedOldest",
		descending: "addedNewest",
		ascendingLabel: "Oldest First",
		descendingLabel: "Newest First",
	},
} as const satisfies Record<
	string,
	{
		label: string;
		ascending: LibraryBookSortOrderKey;
		descending: LibraryBookSortOrderKey;
		ascendingLabel: string;
		descendingLabel: string;
	}
>;

export type SortKey = keyof typeof SORT_KEYS;

const KEYS = Object.keys(SORT_KEYS) as SortKey[];

export interface SortChoice {
	key: SortKey;
	descending: boolean;
}

export const sortChoiceOf = (order: LibraryBookSortOrderKey): SortChoice => {
	for (const key of KEYS) {
		if (SORT_KEYS[key].ascending === order) return { key, descending: false };
		if (SORT_KEYS[key].descending === order) return { key, descending: true };
	}
	return { key: "author", descending: false };
};

export const sortOrderOf = ({
	key,
	descending,
}: SortChoice): LibraryBookSortOrderKey =>
	descending ? SORT_KEYS[key].descending : SORT_KEYS[key].ascending;

/**
 * Whether the page offers series order: never (All Books), only (a series,
 * which reads in order), or beside the others, on or off (an author).
 */
export const SERIES_ORDER = {
	none: "none",
	only: "only",
	off: "off",
	on: "on",
} as const;

export type SeriesOrder = (typeof SERIES_ORDER)[keyof typeof SERIES_ORDER];

/** A sort order, or the page's series order. */
export type SortSelection = LibraryBookSortOrderKey | "series";

const inSeriesOrder = (series: SeriesOrder): boolean =>
	series === SERIES_ORDER.only || series === SERIES_ORDER.on;

/** The Sort button's value: what the page sorts by, in a word or two. */
export const sortButtonValue = (
	order: LibraryBookSortOrderKey,
	series: SeriesOrder,
): string =>
	sentenceCase(
		inSeriesOrder(series)
			? "Series Order"
			: SORT_KEYS[sortChoiceOf(order).key].label,
	);

const sentenceCase = (title: string): string =>
	title.charAt(0) + title.slice(1).toLowerCase();

/** Said in a sentence, e.g. "title, A to Z". */
export const sortDescription = (order: LibraryBookSortOrderKey): string => {
	const { key, descending } = sortChoiceOf(order);
	const entry = SORT_KEYS[key];
	return `${entry.label}, ${descending ? entry.descendingLabel : entry.ascendingLabel}`.toLowerCase();
};

const seriesOrderEntries = (
	series: SeriesOrder,
	onSelect: (selection: SortSelection) => void,
): ContextMenuEntry[] =>
	series === SERIES_ORDER.none
		? []
		: [
				{
					id: "series-order",
					label: "Series Order",
					checked: inSeriesOrder(series),
					onSelect: () => onSelect("series"),
				},
				...(series === SERIES_ORDER.only
					? []
					: [{ type: "separator" as const, id: "series-gap" }]),
			];

/**
 * The Mac's sort menu: each key a section heading with its directions
 * beneath, as macOS 14 and later title a menu's sections; one checkmark.
 */
export const macSortMenu = (
	order: LibraryBookSortOrderKey,
	series: SeriesOrder,
	onSelect: (selection: SortSelection) => void,
): ContextMenuEntry[] => {
	if (series === SERIES_ORDER.only) return seriesOrderEntries(series, onSelect);
	const checks = !inSeriesOrder(series);
	return [
		...seriesOrderEntries(series, onSelect),
		...KEYS.flatMap((key, index) => {
			const entry = SORT_KEYS[key];
			const directions: ContextMenuEntry[] = [
				{
					id: entry.ascending,
					label: entry.ascendingLabel,
					checked: checks && order === entry.ascending,
					onSelect: () => onSelect(entry.ascending),
				},
				{
					id: entry.descending,
					label: entry.descendingLabel,
					checked: checks && order === entry.descending,
					onSelect: () => onSelect(entry.descending),
				},
			];
			// Date added reads newest first, as Finder's does.
			if (key === "added") directions.reverse();
			return [
				...(index > 0
					? [{ type: "separator" as const, id: `${key}-gap` }]
					: []),
				{ type: "header" as const, id: `${key}-heading`, label: entry.label },
				...directions,
			];
		}),
	];
};

/**
 * Windows' sort menu, shaped as File Explorer's: the keys, a separator,
 * then Ascending and Descending, each named in words.
 */
export const windowsSortMenu = (
	order: LibraryBookSortOrderKey,
	series: SeriesOrder,
	onSelect: (selection: SortSelection) => void,
): ContextMenuEntry[] => {
	if (series === SERIES_ORDER.only) return seriesOrderEntries(series, onSelect);
	const choice = sortChoiceOf(order);
	const checks = !inSeriesOrder(series);
	return [
		...seriesOrderEntries(series, onSelect),
		...KEYS.map((key) => ({
			id: key,
			label: SORT_KEYS[key].label,
			checked: checks && choice.key === key,
			onSelect: () => onSelect(sortOrderOf({ ...choice, key })),
		})),
		{ type: "separator", id: "direction-gap" },
		{
			id: "ascending",
			label: "Ascending",
			checked: checks && !choice.descending,
			onSelect: () => onSelect(sortOrderOf({ ...choice, descending: false })),
		},
		{
			id: "descending",
			label: "Descending",
			checked: checks && choice.descending,
			onSelect: () => onSelect(sortOrderOf({ ...choice, descending: true })),
		},
	];
};

/**
 * The view options after the sort: each its own on-off item, as Finder's
 * View menu shows them.
 */
export const viewOptionEntries = (
	display: { showCaptions: boolean; fadeRead: boolean },
	onToggle: (option: "showCaptions" | "fadeRead") => void,
): ContextMenuEntry[] => [
	{ type: "separator", id: "view-gap" },
	{
		id: "show-captions",
		label: "Show Titles and Authors",
		checked: display.showCaptions,
		toggle: true,
		onSelect: () => onToggle("showCaptions"),
	},
	{
		id: "fade-read",
		label: "Fade Read Books",
		checked: display.fadeRead,
		toggle: true,
		onSelect: () => onToggle("fadeRead"),
	},
];
