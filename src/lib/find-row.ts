/** The widths a find row lays out, measured at their natural size. */
export interface FindRowWidths {
	/** The width the find field asks for. */
	find: number;
	/** Filter, Clear and the filter-bar actions together. */
	filter: number;
	chips: readonly number[];
	controls: number;
}

/** Space between the row's parts, and between chips. */
export const FIND_ROW_GAP = 8;
export const CHIP_GAP = 6;

/** The clean layouts a find row can take at any width. */
export const FIND_ROW_LAYOUT = {
	oneRow: "oneRow",
	chipsBelow: "chipsBelow",
	split: "split",
} as const;

export type FindRowLayout =
	(typeof FIND_ROW_LAYOUT)[keyof typeof FIND_ROW_LAYOUT];

const chipRun = (chips: readonly number[]): number =>
	chips.reduce((sum, width) => sum + width, 0) +
	Math.max(0, chips.length - 1) * CHIP_GAP;

const needed = (widths: readonly number[]): number => {
	const parts = widths.filter((width) => width > 0);
	return (
		parts.reduce((sum, width) => sum + width, 0) +
		Math.max(0, parts.length - 1) * FIND_ROW_GAP
	);
};

/**
 * Whether the field, Filter, the chips and Sort fit on one row of
 * `available` pixels.
 */
export const fitsOneRow = (
	{ find, filter, chips, controls }: FindRowWidths,
	available: number,
): boolean => needed([find, filter, chipRun(chips), controls]) <= available;

/**
 * The row's layout: whenever any chips are present they always take a
 * full-width second row below the find field, Filter and controls, so they
 * never squeeze between Save… and Grid/List or jump rows as they change.
 * Without chips, one row holds while everything fits; otherwise the
 * controls move to a second row, keeping the outer edges aligned.
 */
export const findRowLayout = (
	widths: FindRowWidths,
	available: number,
): FindRowLayout => {
	if (widths.chips.length > 0) return FIND_ROW_LAYOUT.chipsBelow;
	if (fitsOneRow(widths, available)) return FIND_ROW_LAYOUT.oneRow;
	return FIND_ROW_LAYOUT.split;
};
