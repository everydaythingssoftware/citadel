/**
 * The chip bar keeps to one line while folded: as many chips as fit, then
 * "N more". Pure: the page measures, and this decides.
 */

export interface ChipFoldInput {
	/** Each chip's width with its gap, in order. */
	widths: readonly number[];
	/** The line's room. */
	room: number;
	/** The "N more" control's width, without a gap. */
	more: number;
}

const totalWidth = (widths: readonly number[]): number =>
	widths.reduce((sum, width) => sum + width, 0);

/**
 * Which chips show on the folded line. Chips marked `pinned` (active drop
 * targets) always show, so they can still be dropped on; the others fill
 * the remaining room beside "N more", with the first kept when nothing fits.
 */
export const chipsVisible = ({
	widths,
	room,
	more,
	pinned = [],
}: ChipFoldInput & {
	pinned?: readonly number[];
}): boolean[] => {
	if (widths.length === 0) return [];
	if (totalWidth(widths) <= room) return widths.map(() => true);
	const pinnedSet = new Set(
		pinned.filter((index) => index >= 0 && index < widths.length),
	);
	if (pinnedSet.size === widths.length) return widths.map(() => true);
	const visible = widths.map(() => false);
	let used = more;
	for (const index of pinnedSet) {
		used += widths[index] ?? 0;
		visible[index] = true;
	}
	for (let index = 0; index < widths.length; index += 1) {
		if (pinnedSet.has(index)) continue;
		const width = widths[index] ?? 0;
		if (used + width > room) break;
		used += width;
		visible[index] = true;
	}
	if (!visible.some(Boolean)) {
		const first = widths.findIndex((_, index) => !pinnedSet.has(index));
		if (first >= 0) visible[first] = true;
	}
	return visible;
};

/** "11 more": the chips folded away. */
export const moreLabel = (folded: number): string => `${folded} more`;
