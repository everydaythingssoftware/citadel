import type { PointerEvent } from "react";

/**
 * Shows an ellipsized element's full text as its tooltip, and none when it
 * all fits, as Finder does for long names. Checked on hover, since the
 * width changes with the window.
 */
export const titleWhenTruncated = (event: PointerEvent<HTMLElement>): void => {
	const element = event.currentTarget;
	const truncated =
		element.scrollWidth > element.clientWidth ||
		element.scrollHeight > element.clientHeight;
	element.title = truncated ? (element.textContent ?? "") : "";
};
