import { useEffect, useState } from "react";
import {
	initialChipOrder,
	orderChipsNewestFirst,
	sameChipKeys,
} from "@/lib/chip-order";

/** A newly added chip keeps its ring for about as long as the animation. */
const RING_MS = 1400;

interface ChipOrderState {
	order: string[];
	lastKeys: string[];
	newest: string | null;
}

/**
 * Keeps track of chip keys between renders: newly added chips move to the
 * front, and the newly added one is marked `newest` briefly so its slot can
 * ring. A whole new set (first render, a new page) is not an addition.
 */
export const useChipOrder = (
	keys: readonly string[],
): { keys: string[]; newest: string | null } => {
	const [state, setState] = useState<ChipOrderState>(() => ({
		order: initialChipOrder(keys),
		lastKeys: [...keys],
		newest: null,
	}));
	if (!sameChipKeys(state.lastKeys, keys)) {
		const next = orderChipsNewestFirst(state.order, keys);
		setState({
			order: next.keys,
			lastKeys: [...keys],
			newest: next.newest,
		});
	}
	useEffect(() => {
		if (state.newest === null) return;
		const newest = state.newest;
		const timer = window.setTimeout(() => {
			setState((current) =>
				current.newest === newest ? { ...current, newest: null } : current,
			);
		}, RING_MS);
		return () => window.clearTimeout(timer);
	}, [state.newest]);
	return { keys: state.order, newest: state.newest };
};
