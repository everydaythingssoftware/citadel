/** The widths a find row lays out, measured at their natural size. */
export interface FindRowWidths {
	/** The width the find field asks for. */
	find: number;
	filter: number;
	chips: readonly number[];
	controls: number;
}

/** Space between the row's parts, and between chips. */
export const FIND_ROW_GAP = 8;
export const CHIP_GAP = 6;

/**
 * Whether the field, Filter, the chips and Sort fit on one row of
 * `available` pixels. When they don't, the chips take a row of their own
 * below, and the rest keep the first.
 */
export const fitsOneRow = (
	{ find, filter, chips, controls }: FindRowWidths,
	available: number,
): boolean => {
	const chipRun =
		chips.reduce((sum, width) => sum + width, 0) +
		Math.max(0, chips.length - 1) * CHIP_GAP;
	const parts = [find, filter, chipRun, controls].filter((width) => width > 0);
	const needed =
		parts.reduce((sum, width) => sum + width, 0) +
		Math.max(0, parts.length - 1) * FIND_ROW_GAP;
	return needed <= available;
};
