import { useEffect, useRef } from "react";

/** The custom property a scroll-linked element reads, from 0 to 1. */
export const SCROLL_PROGRESS = "--ctd-scroll-progress";

/** Custom properties to write, by name. */
export type ScrollStyle = Record<string, string>;

/**
 * Writes `measure()`'s custom properties to `element` on every scroll and
 * resize, once a frame, so styles follow the scroll position directly: a
 * motion that tracks the scroll stops and reverses with it. It writes
 * styles rather than state, so scrolling renders nothing. Measures again
 * when `key` changes, and when `watch` changes size.
 */
export const useScrollStyle = (
	element: HTMLElement | null,
	measure: () => ScrollStyle,
	key?: unknown,
	watch?: HTMLElement | null,
) => {
	const measureRef = useRef(measure);
	measureRef.current = measure;
	// biome-ignore lint/correctness/useExhaustiveDependencies: key measures again for a new page
	useEffect(() => {
		if (!element) return;
		let frame = 0;
		const update = () => {
			frame = 0;
			for (const [name, value] of Object.entries(measureRef.current()))
				element.style.setProperty(name, value);
		};
		const schedule = () => {
			if (frame === 0) frame = requestAnimationFrame(update);
		};
		update();
		// Once more after the page has laid out what it renders with this.
		schedule();
		document.addEventListener("scroll", schedule, {
			capture: true,
			passive: true,
		});
		window.addEventListener("resize", schedule);
		const resizes =
			watch && typeof ResizeObserver !== "undefined"
				? new ResizeObserver(schedule)
				: null;
		if (watch) resizes?.observe(watch);
		return () => {
			resizes?.disconnect();
			cancelAnimationFrame(frame);
			document.removeEventListener("scroll", schedule, { capture: true });
			window.removeEventListener("resize", schedule);
		};
	}, [element, key, watch]);
};

/** `useScrollStyle` writing one progress, 0 to 1, as `--ctd-scroll-progress`. */
export const useScrollProgress = (
	element: HTMLElement | null,
	measure: () => number,
	key?: unknown,
) =>
	useScrollStyle(
		element,
		() => ({ [SCROLL_PROGRESS]: measure().toFixed(3) }),
		key,
	);

/** The bottom edge of the toolbar a slot sits in. */
export const toolbarEdge = (slot: HTMLElement): number =>
	(slot.closest("header") ?? slot).getBoundingClientRect().bottom;
