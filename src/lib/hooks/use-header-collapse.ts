import { type RefObject, useEffect, useState } from "react";

/** Marks a scroll region whose scrolling moves the page's title away. */
export const HEADER_SCROLLER = { "data-collapses-header": "" } as const;

export const HEADER_STATE = {
	/** The large title shows. */
	open: "open",
	/** The page's own region scrolled: the title folds, the find row stays. */
	folded: "folded",
	/** The whole page scrolled, header and all, past the title. */
	scrolledAway: "scrolledAway",
} as const;

export type HeaderState = (typeof HEADER_STATE)[keyof typeof HEADER_STATE];

/** Scrolled past this, the title folds into the toolbar. */
export const FOLD_AT = 24;
/** Back up to this, it opens again: the gap keeps it from flickering. */
const OPEN_AT = 2;

/**
 * Whether the page's large title has given way to a compact one in the
 * toolbar, as a large navigation title does on Apple's platforms. A page
 * that scrolls its own region below the header (the library grid) folds the
 * title; a page that scrolls whole (the lists) scrolls it away.
 */
export const useHeaderCollapse = (
	headerRef: RefObject<HTMLElement | null>,
	visit?: unknown,
): HeaderState => {
	const [state, setState] = useState<HeaderState>(HEADER_STATE.open);
	// Each visit starts open: its region starts at the top, with no scroll
	// to say so.
	// biome-ignore lint/correctness/useExhaustiveDependencies: visit resets the state
	useEffect(() => {
		setState(HEADER_STATE.open);
	}, [visit]);
	useEffect(() => {
		const header = headerRef.current;
		const page = header?.parentElement;
		if (!header || !page) return;
		const onScroll = (event: Event) => {
			const target = event.target;
			if (
				!(target instanceof HTMLElement) ||
				!target.hasAttribute("data-collapses-header")
			)
				return;
			const top = target.scrollTop;
			if (target.contains(header)) {
				const titleEnd =
					header.getBoundingClientRect().top -
					target.getBoundingClientRect().top +
					top +
					header.offsetHeight / 2;
				setState(
					top > titleEnd ? HEADER_STATE.scrolledAway : HEADER_STATE.open,
				);
			} else if (page.contains(target)) {
				setState((current) =>
					(current === HEADER_STATE.folded ? top > OPEN_AT : top > FOLD_AT)
						? HEADER_STATE.folded
						: HEADER_STATE.open,
				);
			}
		};
		document.addEventListener("scroll", onScroll, {
			capture: true,
			passive: true,
		});
		return () =>
			document.removeEventListener("scroll", onScroll, { capture: true });
	}, [headerRef]);
	return state;
};

/**
 * While a page has scrolled whole past its title, its content runs under
 * the toolbar, which a shadow then lifts off it (marked on the root, where
 * the window's styles read it).
 */
export const useToolbarLift = (state: HeaderState) => {
	const lifted = state === HEADER_STATE.scrolledAway;
	useEffect(() => {
		const root = document.documentElement;
		root.toggleAttribute("data-toolbar-lifted", lifted);
		return () => root.removeAttribute("data-toolbar-lifted");
	}, [lifted]);
};
