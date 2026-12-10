/** `value` held between 0 and 1. */
export const unitClamp = (value: number): number =>
	Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/**
 * How far a box has passed up under an edge: 0 while its top is still below
 * the edge, 1 once its bottom is above it, and in between as it crosses.
 */
export const crossedProgress = (
	edge: number,
	box: { top: number; height: number },
): number =>
	box.height <= 0
		? edge > box.top
			? 1
			: 0
		: unitClamp((edge - box.top) / box.height);

/**
 * Where a region should come to rest once its scroll has stopped with the
 * large title part-folded: back to fully open or on to fully folded,
 * whichever is nearer. Undefined when the title already rests at either end.
 */
export const settledScroll = (
	scrollTop: number,
	foldLength: number,
): number | undefined => {
	// Within a pixel of either end is at rest: a zoomed or elastic scroll
	// can stop a fraction short of the end it was sent to.
	if (foldLength <= 0 || scrollTop <= 1 || scrollTop >= foldLength - 1)
		return undefined;
	return scrollTop < foldLength / 2 ? 0 : foldLength;
};
