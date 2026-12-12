import { type RefObject, useLayoutEffect, useState } from "react";

/**
 * The width of an overlay inside `container` (the first match of
 * `selector`) while `active`, so content beneath can leave room for it.
 */
export const useOverlayInset = (
	container: RefObject<HTMLElement | null>,
	selector: string,
	active: boolean,
): number => {
	const [inset, setInset] = useState(0);
	useLayoutEffect(() => {
		const overlay = active
			? container.current?.querySelector<HTMLElement>(selector)
			: null;
		if (!overlay) {
			setInset(0);
			return;
		}
		const measure = () => setInset(overlay.offsetWidth);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(overlay);
		return () => observer.disconnect();
	}, [container, selector, active]);
	return inset;
};
