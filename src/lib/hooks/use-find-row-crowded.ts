import { useEffect, useState } from "react";
import { fitsOneRow } from "@/lib/find-row";

/** The width the find field asks for on a row it shares. */
const FIND_WIDTH = 230;

const width = (element: Element | null): number =>
	element === null ? 0 : element.getBoundingClientRect().width;

/**
 * Whether a find row is too full for one row, measured as it and its
 * chips change size. Each part is measured at its natural width, which is
 * the same on one row or two, so the answer can't flip back and forth.
 */
export const useFindRowCrowded = (
	row: HTMLElement | null,
	parts: { filter: string; chips: string; controls: string },
): boolean => {
	const [crowded, setCrowded] = useState(false);
	useEffect(() => {
		if (!row || typeof ResizeObserver === "undefined") return;
		const measure = () => {
			const chips = row.querySelector(`.${parts.chips}`);
			setCrowded(
				!fitsOneRow(
					{
						find: FIND_WIDTH,
						filter: width(row.querySelector(`.${parts.filter}`)),
						chips: [...(chips?.children ?? [])].map(width),
						controls: width(row.querySelector(`.${parts.controls}`)),
					},
					row.clientWidth,
				),
			);
		};
		const observer = new ResizeObserver(measure);
		const watch = () => {
			observer.disconnect();
			observer.observe(row);
			for (const part of row.children) observer.observe(part);
			for (const chip of row.querySelector(`.${parts.chips}`)?.children ?? [])
				observer.observe(chip);
		};
		watch();
		const changes = new MutationObserver(() => {
			watch();
			measure();
		});
		changes.observe(row, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			changes.disconnect();
		};
	}, [row, parts.filter, parts.chips, parts.controls]);
	return crowded;
};
