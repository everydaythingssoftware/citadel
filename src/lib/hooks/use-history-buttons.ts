import {
	useCanGoBack,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

export interface HistoryButtons {
	canGoBack: boolean;
	canGoForward: boolean;
	back: () => void;
	forward: () => void;
}

interface HistoryState {
	__TSR_index?: number;
}

/**
 * Back and Forward through the window's own history, as Safari and Finder
 * do: Back restores the page as it was left. Forward is only on after Back,
 * until a new page is opened.
 */
export const useHistoryButtons = (): HistoryButtons => {
	const router = useRouter();
	const canGoBack = useCanGoBack();
	const index =
		useRouterState({
			select: (state) =>
				(state.location.state as HistoryState | undefined)?.__TSR_index,
		}) ?? 0;
	const [furthest, setFurthest] = useState(index);
	const previous = useRef(index);
	const steppedForward = useRef(false);

	useEffect(() => {
		const forwardStep = steppedForward.current;
		steppedForward.current = false;
		const from = previous.current;
		previous.current = index;
		// Opening a new page drops whatever Forward led to; Back and
		// Forward themselves keep it.
		if (index > from && !forwardStep) setFurthest(index);
		else setFurthest((current) => Math.max(current, index));
	}, [index]);

	const back = useCallback(() => router.history.back(), [router]);
	const forward = useCallback(() => {
		steppedForward.current = true;
		router.history.forward();
	}, [router]);

	return { canGoBack, canGoForward: index < furthest, back, forward };
};
