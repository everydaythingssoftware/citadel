/**
 * Scroll regions the router records per history entry, so going Back can
 * return to where the entry was left. Pages apply the record themselves
 * (useEntryScroll): their content can arrive after the route renders, when
 * the router's own restore would land short.
 */
export const SCROLL_REGION = {
	libraryGrid: "library-grid",
	libraryList: "library-list",
	/** The content panel, whose scroll the list pages' rows share. */
	page: "page",
} as const;

export type TScrollRegion = (typeof SCROLL_REGION)[keyof typeof SCROLL_REGION];

export const scrollRegionAttributes = (region: TScrollRegion) => ({
	"data-scroll-restoration-id": region,
});

/** Record scroll positions, but leave restoring them to the pages. */
export const scrollRestorationOptions = {
	scrollRestoration: () => false,
};

/**
 * Where a scroll region goes as it mounts at a history entry: the offset
 * recorded for the entry, else the top.
 *
 * A region that outlives its views — the content panel, whose scroll every
 * list page's rows share — can find another page's offset on it when it
 * mounts. Where the region is the view's own element, as the book grid's
 * is, it is at the top already.
 */
export const mountScrollOffset = (recorded: number | undefined): number =>
	recorded ?? 0;

/**
 * Where a scroll region goes on arriving at a history entry: the offset
 * recorded for the entry; else the top, once the entry's content is in.
 * `null` leaves it where it is: an entry with no record whose view the
 * region already holds (a shelf's page after "Update shelf", which changes
 * the URL and not the books) has nothing to scroll to.
 */
export const arrivalScrollOffset = (
	recorded: number | undefined,
	viewReady: boolean,
): number | null => recorded ?? (viewReady ? null : 0);
