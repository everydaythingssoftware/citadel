import { formatCount } from "@/lib/book-count";
import type { FilterMatch } from "@/lib/filter-expression";

/**
 * How many books filters or find hide from the page: under the grid, and
 * in the empty state when they hide every one. A result count, not counts
 * beside values. The baseline is the page before any filter (the library,
 * an author's books; on a shelf with filters laid over it, the shelf).
 */
export const hiddenByFilters = ({
	shown,
	baseline,
	filtering,
}: {
	/** Books the page shows now; null while loading. */
	shown: number | null;
	/** Books it would show unfiltered; null while counting. */
	baseline: number | null;
	/** Filters or find narrow the page (not a shelf's own rules). */
	filtering: boolean;
}): number =>
	!filtering || shown === null || baseline === null
		? 0
		: Math.max(0, baseline - shown);

/**
 * Under the books, over Clear filters: "5 more books are hidden by
 * filters." "More" because some books show above it.
 */
export const hiddenLine = (hidden: number): string =>
	hidden === 1
		? "1 more book is hidden by filters."
		: `${formatCount(hidden)} more books are hidden by filters.`;

/** What the page holds before any filter, for the empty state's hint. */
export const HIDDEN_FROM = {
	library: "library",
	shelf: "shelf",
	place: "place",
} as const;
export type HiddenFrom = (typeof HIDDEN_FROM)[keyof typeof HIDDEN_FROM];

const WHERE: Record<HiddenFrom, string> = {
	library: " in the library",
	shelf: " on this shelf",
	place: " here",
};

/**
 * The empty state's hint when filters hide every book, over its Clear
 * filters button: the count, plainly, without naming filters twice. "All
 * 44 books in the library are hidden."; on a shelf, the shelf's books.
 * With the count unknown, still says what happened.
 */
export const allHiddenHint = (
	hidden: number,
	from: HiddenFrom,
	match: FilterMatch = "all",
): string => {
	const where = WHERE[from];
	if (match === "any") {
		if (hidden <= 0) return `No book${where} matches any of these filters.`;
		if (hidden === 1)
			return `The one book${where} matches none of these filters.`;
		if (hidden === 2)
			return `Neither book${where} matches any of these filters.`;
		return `None of the ${formatCount(hidden)} books${where} matches any of these filters.`;
	}
	if (hidden <= 0) return `Every book${where} is hidden.`;
	if (hidden === 1) return `The one book${where} is hidden.`;
	if (hidden === 2) return `Both books${where} are hidden.`;
	return `All ${formatCount(hidden)} books${where} are hidden.`;
};
