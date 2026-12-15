import { useLayoutEffect, useRef, useState } from "react";
import { chipsVisible } from "@/lib/chip-fold";
import { SHELF_DROP_ATTRIBUTE } from "@/lib/shelf-drop";

/** A guess at "N more" until it has been measured once. */
const MORE_GUESS = 96;

export interface ChipFold {
	/** Which chips show now, by position; active drop & pinned chips stay visible. */
	visible: readonly boolean[];
	/** Folded chips. */
	foldedCount: number;
	/** Some chips don't fit on one line: the overflow control shows. */
	overflows: boolean;
	/** Whether the slot at `index` is folded behind "N more". */
	isFolded: (index: number) => boolean;
}

interface ChipFoldLayout {
	keyList: string;
	visible: boolean[];
	overflows: boolean;
}

const sameVisible = (a: readonly boolean[], b: readonly boolean[]): boolean =>
	a.length === b.length && a.every((shown, index) => shown === b[index]);

/**
 * Measures the chip bar and decides what stays on its first line. Every
 * chip stays mounted, folded ones out of the flow, so each keeps its width
 * to measure and its popover. Active drop targets (`data-shelf-drop`) and
 * the pinned chip being edited always stay visible.
 */
export const useChipFold = ({
	list,
	keys,
	reserved = 0,
	pinnedChip = null,
}: {
	/** The chips' line, its slots marked `data-chip-slot`. */
	list: HTMLElement | null;
	keys: readonly string[];
	/** Room the first line keeps for other parts at its end. */
	reserved?: number;
	/** A chip key kept in view while active. */
	pinnedChip?: string | null;
}): ChipFold => {
	const keyList = keys.join("\u0000");
	const [layout, setLayout] = useState<ChipFoldLayout>(() => ({
		keyList,
		visible: keys.map(() => true),
		overflows: false,
	}));
	const moreWidth = useRef(MORE_GUESS);
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyList stands for keys
	useLayoutEffect(() => {
		if (list === null) return;
		const store = (forKeys: string, visible: boolean[], overflows: boolean) => {
			setLayout((current) =>
				current.keyList === forKeys &&
				current.overflows === overflows &&
				sameVisible(current.visible, visible)
					? current
					: { keyList: forKeys, visible, overflows },
			);
		};
		const measure = () => {
			const slots = [
				...list.querySelectorAll<HTMLElement>(":scope > [data-chip-slot]"),
			];
			const widths = slots.map(
				(slot) => slot.getBoundingClientRect().width + 6,
			);
			const pinned = slots.flatMap((slot, index) =>
				keys[index] === pinnedChip ||
				slot.hasAttribute(SHELF_DROP_ATTRIBUTE) ||
				slot.querySelector(`[${SHELF_DROP_ATTRIBUTE}]`) !== null
					? [index]
					: [],
			);
			const room = list.clientWidth - reserved;
			const more = list.querySelector<HTMLElement>(":scope > [data-chip-more]");
			if (more !== null && more.offsetWidth > 0)
				moreWidth.current = more.getBoundingClientRect().width;
			const visible = chipsVisible({
				widths,
				room,
				more: moreWidth.current,
				pinned,
			});
			const overflows = visible.some((shown) => !shown);
			store(keyList, visible, overflows);
		};
		measure();
		const resize =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(measure);
		if (resize !== null) {
			resize.observe(list);
			for (const slot of list.querySelectorAll(":scope > [data-chip-slot]"))
				resize.observe(slot);
		}
		const mutations =
			typeof MutationObserver === "undefined"
				? null
				: new MutationObserver(measure);
		mutations?.observe(list, {
			subtree: true,
			attributes: true,
			attributeFilter: [SHELF_DROP_ATTRIBUTE],
		});
		return () => {
			resize?.disconnect();
			mutations?.disconnect();
		};
	}, [list, keyList, reserved, pinnedChip]);
	const current =
		layout.keyList === keyList
			? layout
			: { visible: keys.map(() => true), overflows: false };
	return {
		visible: current.visible,
		foldedCount: current.visible.filter((shown) => !shown).length,
		overflows: current.overflows,
		isFolded: (index) => !(current.visible[index] ?? true),
	};
};
