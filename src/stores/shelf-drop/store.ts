import { create } from "zustand";
import { SHELF_ACKNOWLEDGE_MS } from "@/lib/shelf-drop";

interface ShelfDropState {
	/** The shelf row books are held over. */
	target: string | null;
	/**
	 * Last non-null target hovered during the drag, kept briefly after
	 * `setBooksDragging(false)` so a native macOS `drop` event that arrives
	 * right after `startDrag`'s end callback still knows what was hovered.
	 */
	lastTarget: string | null;
	lastTargetAt: number;
	/** The shelf row saying it just gained or lost books. */
	acknowledged: string | null;
	/** How many books it gained (+) or lost (−) for its +N / −N bubble. */
	acknowledgedDelta: number | null;
	/** Books from the grid are being dragged. */
	dragging: boolean;
	/** The books being dragged, by id, known from the drag's first frame. */
	dragged: readonly string[];
	/** Drop changes still being written; the drag stays up until they land. */
	pendingDrops: number;
	/** The drag ended while a drop was still being written. */
	finishing: boolean;
}

/** Books dragged onto a sidebar shelf: where they hover, where they landed. */
export const useShelfDrop = create<ShelfDropState>(() => ({
	target: null,
	lastTarget: null,
	lastTargetAt: 0,
	acknowledged: null,
	acknowledgedDelta: null,
	dragging: false,
	dragged: [],
	pendingDrops: 0,
	finishing: false,
}));

/** A drag of these books from the grid has started: one update, one frame. */
export const startBooksDrag = (dragged: readonly string[]) =>
	useShelfDrop.setState({
		dragging: true,
		dragged,
		finishing: false,
		lastTarget: null,
		lastTargetAt: 0,
	});

/** A drop is being applied; keep the dragged state up until it settles. */
export const beginShelfDrop = () => {
	const { pendingDrops } = useShelfDrop.getState();
	useShelfDrop.setState({ pendingDrops: pendingDrops + 1 });
};

/** A drop settled: clear the drag once no other drop is still being applied. */
export const finishShelfDrop = () => {
	const state = useShelfDrop.getState();
	const pendingDrops = Math.max(0, state.pendingDrops - 1);
	if (pendingDrops > 0) {
		useShelfDrop.setState({ pendingDrops });
		return;
	}
	if (state.dragging || state.finishing) {
		useShelfDrop.setState({
			pendingDrops: 0,
			finishing: false,
			dragging: false,
			dragged: [],
			target: null,
		});
		return;
	}
	if (state.pendingDrops !== 0) useShelfDrop.setState({ pendingDrops: 0 });
};

export const setBooksDragging = (dragging: boolean) => {
	if (dragging) {
		if (!useShelfDrop.getState().dragging)
			useShelfDrop.setState({ dragging, finishing: false });
		return;
	}
	const state = useShelfDrop.getState();
	if (state.pendingDrops > 0) {
		if (!state.finishing) useShelfDrop.setState({ finishing: true });
		return;
	}
	if (state.dragging || state.finishing)
		useShelfDrop.setState({
			dragging: false,
			dragged: [],
			target: null,
			finishing: false,
		});
};

export const setShelfDropTarget = (target: string | null) => {
	const state = useShelfDrop.getState();
	if (target === null) {
		if (state.target !== null || state.lastTarget !== null)
			useShelfDrop.setState({
				target: null,
				lastTarget: null,
				lastTargetAt: 0,
			});
		return;
	}
	const now = Date.now();
	if (state.target !== target || state.lastTarget !== target) {
		useShelfDrop.setState({ target, lastTarget: target, lastTargetAt: now });
	} else {
		useShelfDrop.setState({ lastTargetAt: now });
	}
};

/**
 * Returns the target hovered just before the drag ended (if within
 * `maxAgeMs`) and clears it. Covers the macOS race where `startDrag`'s end
 * callback unmounts a dashed drop chip milliseconds before `onDragDropEvent`
 * delivers `"drop"`.
 */
export const consumeRecentShelfDropTarget = (maxAgeMs = 500): string | null => {
	const { lastTarget, lastTargetAt } = useShelfDrop.getState();
	if (lastTarget === null) return null;
	useShelfDrop.setState({ lastTarget: null, lastTargetAt: 0 });
	return Date.now() - lastTargetAt <= maxAgeMs ? lastTarget : null;
};

let acknowledgeTimer: ReturnType<typeof setTimeout> | undefined;

/** The shelf's row says it just gained (+) or lost (−) books for a moment. */
export const acknowledgeShelf = (shelfId: string, delta?: number) => {
	clearTimeout(acknowledgeTimer);
	useShelfDrop.setState({ acknowledged: null, acknowledgedDelta: null });
	requestAnimationFrame(() => {
		useShelfDrop.setState({
			acknowledged: shelfId,
			acknowledgedDelta: delta ?? null,
		});
		acknowledgeTimer = setTimeout(
			() =>
				useShelfDrop.setState({ acknowledged: null, acknowledgedDelta: null }),
			SHELF_ACKNOWLEDGE_MS,
		);
	});
};
