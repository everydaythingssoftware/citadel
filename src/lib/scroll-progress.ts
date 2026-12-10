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
