import { type RefObject, useLayoutEffect } from "react";
import { useBookGridLayout } from "@/lib/hooks/use-book-grid-layout";

/**
 * The custom properties a page's header reads for its side insets, so the
 * title and find row start and end where the book grid below does. The right
 * inset differs on platforms whose scroll region reserves a scrollbar gutter.
 */
export const CONTENT_INSET_PROPERTY = "--ctd-content-inset";
export const CONTENT_INSET_RIGHT_PROPERTY = "--ctd-content-inset-right";

/**
 * Publishes how far a centred block of `blockWidth` sits from the edges of
 * `wrapperRef`, on the page that owns the scroll region (`data-owns-scroll`),
 * or on the wrapper itself when it is the page.
 */
export const useContentInset = (
	wrapperRef: RefObject<HTMLElement | null>,
	blockWidth: number,
): void => {
	useLayoutEffect(() => {
		const wrapper = wrapperRef.current;
		const page = wrapper?.closest<HTMLElement>("[data-owns-scroll]") ?? wrapper;
		if (!wrapper || !page) return;
		const update = () => {
			const pageRect = page.getBoundingClientRect();
			const wrapperRect = wrapper.getBoundingClientRect();
			const blockInset = Math.max(0, (wrapper.clientWidth - blockWidth) / 2);
			const left = Math.max(0, wrapperRect.left - pageRect.left + blockInset);
			const right = Math.max(
				0,
				pageRect.right - wrapperRect.right + blockInset,
			);
			page.style.setProperty(CONTENT_INSET_PROPERTY, `${Math.round(left)}px`);
			page.style.setProperty(
				CONTENT_INSET_RIGHT_PROPERTY,
				`${Math.round(right)}px`,
			);
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(wrapper);
		observer.observe(page);
		return () => {
			observer.disconnect();
			page.style.removeProperty(CONTENT_INSET_PROPERTY);
			page.style.removeProperty(CONTENT_INSET_RIGHT_PROPERTY);
		};
	}, [wrapperRef, blockWidth]);
};

/**
 * A list page's content edge: where the cover grid's first column would
 * start at this width, so titles and tables line up from page to page.
 */
export const useLibraryContentEdge = (
	pageRef: RefObject<HTMLElement | null>,
): void => {
	const layout = useBookGridLayout({ wrapperRef: pageRef });
	useContentInset(pageRef, layout.blockWidth);
};
