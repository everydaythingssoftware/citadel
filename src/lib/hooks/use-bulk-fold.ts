import { useLayoutEffect, useState } from "react";
import { bulkItemsThatFit } from "@/lib/bulk-actions";

/** A guess at More's width until it has been measured. */
const MORE_GUESS = 40;

export interface BulkFold {
	/** The bar. */
	bar: (element: HTMLElement | null) => void;
	/** The row every action is drawn in once, out of sight, to measure. */
	measure: (element: HTMLElement | null) => void;
	/** How many actions show in the bar; More holds the rest. */
	shown: number;
}

/**
 * Fits the selection bar's actions to the room it has: the panel's width,
 * less the details drawer's and the bar's own count and ×. What doesn't
 * fit goes behind More (`bulkItemsThatFit`), so nothing overlaps.
 */
export const useBulkFold = (
	itemKeys: readonly string[],
	rightInset: number,
): BulkFold => {
	const [bar, setBar] = useState<HTMLElement | null>(null);
	const [measurer, setMeasurer] = useState<HTMLElement | null>(null);
	const [shown, setShown] = useState(itemKeys.length);
	const keys = itemKeys.join("\u0000");
	// biome-ignore lint/correctness/useExhaustiveDependencies: keys stands for itemKeys
	useLayoutEffect(() => {
		const panel = bar?.parentElement;
		if (bar === null || measurer === null || !panel) return;
		const measure = () => {
			const parts = [...measurer.children] as HTMLElement[];
			const more = parts.pop();
			// Each with the 2px gap before the next.
			const widths = parts.map(
				(part) => part.getBoundingClientRect().width + 2,
			);
			const actions = bar.querySelector<HTMLElement>("[data-bulk-actions]");
			const fixed =
				bar.getBoundingClientRect().width -
				(actions?.getBoundingClientRect().width ?? 0);
			const room = panel.clientWidth - rightInset - 16 - fixed;
			setShown(
				bulkItemsThatFit({
					widths,
					room,
					more: more?.getBoundingClientRect().width ?? MORE_GUESS,
				}),
			);
		};
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(panel);
		observer.observe(measurer);
		return () => observer.disconnect();
	}, [bar, measurer, keys, rightInset]);
	return { bar: setBar, measure: setMeasurer, shown };
};
