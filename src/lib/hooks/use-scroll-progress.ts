import { useEffect, useRef } from "react";

/** The custom property the progress is written to, from 0 to 1. */
export const SCROLL_PROGRESS = "--ctd-scroll-progress";

/**
 * Writes `measure()` to `element`'s `--ctd-scroll-progress` on every scroll
 * and resize, once a frame, so styles can follow the scroll position
 * directly: a motion that tracks the scroll stops and reverses with it.
 * It writes the style rather than state, so scrolling renders nothing.
 * Measures again when `key` changes.
 */
export const useScrollProgress = (
	element: HTMLElement | null,
	measure: () => number,
	key?: unknown,
) => {
	const measureRef = useRef(measure);
	measureRef.current = measure;
	// biome-ignore lint/correctness/useExhaustiveDependencies: key measures again for a new page
	useEffect(() => {
		if (!element) return;
		let frame = 0;
		const update = () => {
			frame = 0;
			element.style.setProperty(
				SCROLL_PROGRESS,
				measureRef.current().toFixed(3),
			);
		};
		const schedule = () => {
			if (frame === 0) frame = requestAnimationFrame(update);
		};
		update();
		document.addEventListener("scroll", schedule, {
			capture: true,
			passive: true,
		});
		window.addEventListener("resize", schedule);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("scroll", schedule, { capture: true });
			window.removeEventListener("resize", schedule);
		};
	}, [element, key]);
};

/** The bottom edge of the toolbar a slot sits in. */
export const toolbarEdge = (slot: HTMLElement): number =>
	(slot.closest("header") ?? slot).getBoundingClientRect().bottom;
