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
 * A chip whose key carries this prefix keeps its given place instead of
 * moving to the front when added: a shelf's source chips follow the
 * shelf's own source order, in the draft, after Save and after Revert.
 */
const FIXED_CHIP_PREFIX = "fixed:";

export const fixedChipKey = (key: string): string =>
	`${FIXED_CHIP_PREFIX}${key}`;

const isFixed = (key: string): boolean => key.startsWith(FIXED_CHIP_PREFIX);

/** The order a bar starts with: fixed chips first, as given, then the rest. */
export const initialChipOrder = (incoming: readonly string[]): string[] => [
	...incoming.filter(isFixed),
	...incoming.filter((key) => !isFixed(key)),
];

/**
 * Reorders `incoming` keys against the `previous` order. A whole new set
 * (first render, a new page or shelf) keeps its given order and rings
 * nothing; keys added to a continuing set go to the front. Fixed chips
 * lead, in their given order, and ring without moving.
 */
export const orderChipsNewestFirst = (
	previous: readonly string[],
	incoming: readonly string[],
): ChipOrder => {
	const known = new Set(previous);
	const incomingSet = new Set(incoming);
	if (previous.length > 0 && !previous.some((key) => incomingSet.has(key)))
		return { keys: initialChipOrder(incoming), newest: null };
	const fixed = incoming.filter(isFixed);
	const added = incoming.filter((key) => !isFixed(key) && !known.has(key));
	const previousSurvivors = previous.filter(
		(key) => !isFixed(key) && incomingSet.has(key),
	);
	return {
		keys: [...fixed, ...added, ...previousSurvivors],
		newest: added[0] ?? fixed.find((key) => !known.has(key)) ?? null,
	};
};
