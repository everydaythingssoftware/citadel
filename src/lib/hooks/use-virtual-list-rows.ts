import { useRouterState } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState } from "react";

import { useEntryScroll } from "@/lib/hooks/use-entry-scroll";
import { SCROLL_REGION } from "@/lib/navigation";

const OVERSCAN_ROWS = 10;

const findScrollParent = (element: HTMLElement): HTMLElement | null => {
	for (let node = element.parentElement; node; node = node.parentElement) {
		if (["auto", "scroll"].includes(getComputedStyle(node).overflowY)) {
			return node;
		}
	}
	return null;
};

/**
 * Virtualizes a page-level list of id-keyed rows (authors, series, tags,
 * publishers) inside the nearest scrolling ancestor, so the page's sticky
 * header and footer keep pinning to that same region.
 *
 * Coming Back to the page's history entry returns the list to where it was
 * left, with the virtualizer starting there; arriving at the page fresh
 * starts at the top. Scrolls back to the top when `resetKey` changes. It
 * defaults to the list itself (e.g. a new search term); pass a narrower key
 * when the list also changes for edits that should keep the reader's place.
 *
 * `rowHeight` is one row as the list's own styles make it — its padding, a
 * line and its hairline — so the rows above a restored offset are where the
 * virtualizer's estimate says they are and the offset stays as it was left.
 */
export const useVirtualListRows = <T extends { id: number | string }>(
	items: T[],
	rowHeight: number,
	resetKey: unknown = items,
) => {
	const rowsRef = useRef<HTMLDivElement>(null);
	const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
	const [scrollMargin, setScrollMargin] = useState(0);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});

	useLayoutEffect(() => {
		const rows = rowsRef.current;
		if (!rows) return;
		const parent = findScrollParent(rows);
		setScrollElement(parent);
		if (!parent) return;

		const measure = () => {
			setScrollMargin(
				rows.getBoundingClientRect().top -
					parent.getBoundingClientRect().top +
					parent.scrollTop,
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(parent);
		return () => observer.disconnect();
	}, []);

	const previousResetKey = useRef(resetKey);
	useLayoutEffect(() => {
		if (!Object.is(previousResetKey.current, resetKey)) {
			if (scrollElement) scrollElement.scrollTop = 0;
			previousResetKey.current = resetKey;
		}
	}, [resetKey, scrollElement]);

	// The content panel is the page's scroll region, shared by every list:
	// the pathname says which page's rows it holds, so another page's offset
	// never carries over. Declared after the reset above, so a restored
	// offset wins when both land at once.
	const scrollElementRef = useRef(scrollElement);
	scrollElementRef.current = scrollElement;
	const { startOffset } = useEntryScroll({
		region: SCROLL_REGION.page,
		elementRef: scrollElementRef,
		viewKey: pathname,
		placeKey: pathname,
		viewReady: scrollElement !== null && items.length > 0,
		content: items,
	});

	const virtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => scrollElement,
		getItemKey: (index) => items[index]?.id ?? index,
		estimateSize: () => rowHeight,
		overscan: OVERSCAN_ROWS,
		scrollMargin,
		initialOffset: startOffset ?? 0,
	});

	return { rowsRef, virtualizer, scrollMargin };
};
