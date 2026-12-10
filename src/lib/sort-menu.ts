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

/** The Sort button's value: what the page sorts by, in a word or two. */
export const sortButtonValue = (
	order: LibraryBookSortOrderKey,
	seriesOrder: boolean,
): string =>
	sentenceCase(
		seriesOrder ? "Series Order" : SORT_KEYS[sortChoiceOf(order).key].label,
	);

const sentenceCase = (title: string): string =>
	title.charAt(0) + title.slice(1).toLowerCase();

/** Said in a sentence, e.g. "title, A to Z". */
export const sortDescription = (order: LibraryBookSortOrderKey): string => {
	const { key, descending } = sortChoiceOf(order);
	const entry = SORT_KEYS[key];
	return `${entry.label}, ${descending ? entry.descendingLabel : entry.ascendingLabel}`.toLowerCase();
};

const SERIES_ORDER: ContextMenuEntry = {
	id: "series-order",
	label: "Series Order",
	checked: true,
	onSelect: () => {},
};

/**
 * The Mac's sort menu: each key a section heading with its directions
 * beneath, as macOS 14 and later title a menu's sections; one checkmark.
 */
export const macSortMenu = (
	order: LibraryBookSortOrderKey,
	seriesOrder: boolean,
	onSelect: (order: LibraryBookSortOrderKey) => void,
): ContextMenuEntry[] => {
	if (seriesOrder) return [SERIES_ORDER];
	return KEYS.flatMap((key, index) => {
		const entry = SORT_KEYS[key];
		const directions: ContextMenuEntry[] = [
			{
				id: entry.ascending,
				label: entry.ascendingLabel,
				checked: order === entry.ascending,
				onSelect: () => onSelect(entry.ascending),
			},
			{
				id: entry.descending,
				label: entry.descendingLabel,
				checked: order === entry.descending,
				onSelect: () => onSelect(entry.descending),
			},
		];
		// Date added reads newest first, as Finder's does.
		if (key === "added") directions.reverse();
		return [
			...(index > 0 ? [{ type: "separator" as const, id: `${key}-gap` }] : []),
			{ type: "header" as const, id: `${key}-heading`, label: entry.label },
			...directions,
		];
	});
};

/**
 * Windows' sort menu, shaped as File Explorer's: the keys, a separator,
 * then Ascending and Descending, each named in words.
 */
export const windowsSortMenu = (
	order: LibraryBookSortOrderKey,
	seriesOrder: boolean,
	onSelect: (order: LibraryBookSortOrderKey) => void,
): ContextMenuEntry[] => {
	if (seriesOrder) return [SERIES_ORDER];
	const choice = sortChoiceOf(order);
	return [
		...KEYS.map((key) => ({
			id: key,
			label: SORT_KEYS[key].label,
			checked: choice.key === key,
			onSelect: () => onSelect(sortOrderOf({ ...choice, key })),
		})),
		{ type: "separator", id: "direction-gap" },
		{
			id: "ascending",
			label: "Ascending",
			checked: !choice.descending,
			onSelect: () => onSelect(sortOrderOf({ ...choice, descending: false })),
		},
		{
			id: "descending",
			label: "Descending",
			checked: choice.descending,
			onSelect: () => onSelect(sortOrderOf({ ...choice, descending: true })),
		},
	];
};
