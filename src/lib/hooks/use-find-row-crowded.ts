import { useLayoutEffect, useState } from "react";
import {
	FIND_ROW_LAYOUT,
	type FindRowLayout,
	findRowLayout,
} from "@/lib/find-row";

/** The width the find field asks for on a row it shares. */
const FIND_WIDTH = 230;

const width = (element: Element | null): number =>
	element === null ? 0 : element.getBoundingClientRect().width;

const part = (row: HTMLElement, name: "filter" | "controls"): Element | null =>
	row.querySelector(`[data-find-row-part="${name}"]`);

const chipListOf = (row: HTMLElement): Element | null =>
	row.querySelector("[data-chip-list]");

/**
 * The find row's clean layout: chips take their own full-width row whenever
 * any are present; without chips the row stays one line while its parts
 * fit. Each part is measured at its natural width, so the layout can't flip
 * back and forth between rows.
 */
export const useFindRowLayout = (row: HTMLElement | null): FindRowLayout => {
	const [layout, setLayout] = useState<FindRowLayout>(FIND_ROW_LAYOUT.oneRow);
	useLayoutEffect(() => {
		if (!row) return;
		const measure = () => {
			const chipList = chipListOf(row);
			const chips = chipList
				? [...chipList.children].filter((chip) =>
						chip.hasAttribute("data-chip-slot"),
					)
				: [];
			setLayout(
				findRowLayout(
					{
						find: FIND_WIDTH,
						filter: width(part(row, "filter")),
						chips: chips.map(width),
						controls: width(part(row, "controls")),
					},
					row.clientWidth,
				),
			);
		};
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		const watch = () => {
			observer.disconnect();
			observer.observe(row);
			const filter = part(row, "filter");
			const controls = part(row, "controls");
			const chipList = chipListOf(row);
			for (const each of [filter, controls, chipList]) {
				if (each !== null) observer.observe(each);
			}
			for (const chip of chipList?.children ?? []) observer.observe(chip);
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
	}, [row]);
	return layout;
};
