import { crossedProgress, unitClamp } from "@/lib/scroll-progress";
import { toolbarEdge } from "@/lib/hooks/use-scroll-progress";

/** How far the title has folded, 0 to 1, read by the header and its page. */
export const TITLE_FOLD = "--ctd-title-fold";
/** The title's full height, which the fold takes from the header. */
export const TITLE_HEIGHT = "--ctd-title-height";
/** Room a short region adds at its end, so its title can fold all the way. */
export const TITLE_SLACK = "--ctd-title-slack";
/** The room the title keeps as it folds; "none" until it starts to. */
export const TITLE_ROOM = "--ctd-title-room";
/** How long the scroll rests before a part-folded title settles. */
export const SETTLE_AFTER_MS = 700;

/** The page's own scrolling region below the header, if it has one. */
export const ownRegion = (header: HTMLElement): HTMLElement | null =>
	header.parentElement?.querySelector<HTMLElement>("[data-collapses-header]") ??
	null;

/**
 * How far the large title has folded, 0 to 1, on a page whose own region
 * scrolls below the header: it folds over the region's first stretch of
 * scroll, as tall as the title, so it moves with the scroll.
 */
export const titleFold = (
	header: HTMLElement | null,
	block: HTMLElement | null,
): { progress: number; height: number } => {
	const region = header ? ownRegion(header) : null;
	const height = block?.offsetHeight ?? 0;
	return region === null || height === 0
		? { progress: 0, height }
		: { progress: unitClamp(region.scrollTop / height), height };
};

/**
 * How far the toolbar's compact title has slid in, following the scroll:
 * over the second half of the large title's fold, or as it passes under
 * the toolbar on a page that scrolls whole.
 */
export const toolbarTitleProgress = (
	header: HTMLElement | null,
	block: HTMLElement | null,
	slot: HTMLElement | null,
): number => {
	const title = header?.querySelector("h1");
	if (!header || !title || !slot) return 0;
	if (ownRegion(header) !== null)
		return unitClamp(titleFold(header, block).progress * 2 - 1);
	const scroller = header.closest<HTMLElement>("[data-collapses-header]");
	return scroller === null
		? 0
		: crossedProgress(
				Math.max(toolbarEdge(slot), scroller.getBoundingClientRect().top),
				title.getBoundingClientRect(),
			);
};
