import { type RefObject, useLayoutEffect } from "react";

/**
 * The custom property a page's header reads for its side inset, so the
 * title starts where the first column of content does.
 */
export const CONTENT_INSET_PROPERTY = "--ctd-content-inset";

/**
 * Publishes how far a centred block of `blockWidth` sits from the edge of
 * `wrapperRef`, on the page that owns the scroll region (`data-owns-scroll`).
 */
export const useContentInset = (
	wrapperRef: RefObject<HTMLElement | null>,
	blockWidth: number,
): void => {
	useLayoutEffect(() => {
		const wrapper = wrapperRef.current;
		const page = wrapper?.closest<HTMLElement>("[data-owns-scroll]");
		if (!wrapper || !page) return;
		const update = () => {
			const inset = Math.max(0, (wrapper.clientWidth - blockWidth) / 2);
			page.style.setProperty(CONTENT_INSET_PROPERTY, `${Math.round(inset)}px`);
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(wrapper);
		return () => {
			observer.disconnect();
			page.style.removeProperty(CONTENT_INSET_PROPERTY);
		};
	}, [wrapperRef, blockWidth]);
};
