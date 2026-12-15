/**
 * Chips keep the order they were added in: a newly added chip moves to the
 * front so it is always in view, and is marked as the newest one to ring.
 * Pure: a hook keeps the previous order between renders.
 */

export interface ChipOrder {
	/** Keys with newly added ones first, then the surviving old order. */
	keys: string[];
	/** The chip added since the previous render, if any. */
	newest: string | null;
}

export const sameChipKeys = (
	a: readonly string[],
	b: readonly string[],
): boolean =>
	a.length === b.length && a.every((key, index) => key === b[index]);

/**
 * Reorders `incoming` keys against the `previous` order. A whole new set
 * (first render, a new page or shelf) keeps its given order and rings
 * nothing; keys added to a continuing set go to the front.
 */
export const orderChipsNewestFirst = (
	previous: readonly string[],
	incoming: readonly string[],
): ChipOrder => {
	const known = new Set(previous);
	const added = incoming.filter((key) => !known.has(key));
	const incomingSet = new Set(incoming);
	const previousSurvivors = previous.filter((key) => incomingSet.has(key));
	if (previous.length > 0 && previousSurvivors.length === 0)
		return { keys: [...incoming], newest: null };
	return {
		keys: [...added, ...previousSurvivors],
		newest: added[0] ?? null,
	};
};
