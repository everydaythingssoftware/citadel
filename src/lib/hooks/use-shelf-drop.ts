import type React from "react";
import { useEffect } from "react";
import { dragOutGuard } from "@/lib/drag-out-guard";
import { dropSelectionOnShelf } from "@/lib/hooks/use-shelf-members";
import { usePlatform } from "@/lib/platform/context";
import { carriesBooks, shelfDropTargetOf } from "@/lib/shelf-drop";
import {
	beginShelfDrop,
	consumeRecentShelfDropTarget,
	finishShelfDrop,
	setBooksDragging,
	setShelfDropTarget,
	useShelfDrop as useShelfDropStore,
} from "@/stores/shelf-drop/store";

export interface ShelfDropTarget {
	/** Books are held over the target: it lights up. */
	over: boolean;
	/** The target just gained or lost books. */
	acknowledged: boolean;
	/** How many books the acknowledgement gained (+) or lost (−). */
	acknowledgedDelta: number | null;
	onDragOver: (event: React.DragEvent) => void;
	onDragLeave: (event: React.DragEvent) => void;
	onDrop: (event: React.DragEvent) => void;
}

/** Applies a drop, keeping the drag's target chip up until it lands. */
const startDrop = (key: string, libraryId: string | undefined) => {
	beginShelfDrop();
	try {
		void dropSelectionOnShelf(key, libraryId)
			.finally(finishShelfDrop)
			.catch((error) => console.error(error));
	} catch (error) {
		finishShelfDrop();
		throw error;
	}
};

/** A drop target's state and its browser drag handlers, by drop key. */
const dropTarget = (
	key: string,
	libraryId: string | undefined,
	target: string | null,
	acknowledged: string | null,
	acknowledgedDelta: number | null,
): ShelfDropTarget => ({
	over: target === key,
	acknowledged: acknowledged === key,
	acknowledgedDelta: acknowledged === key ? acknowledgedDelta : null,
	onDragOver: (event) => {
		if (!carriesBooks(event.dataTransfer.types)) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "copy";
		setShelfDropTarget(key);
	},
	onDragLeave: (event) => {
		if (event.currentTarget.contains(event.relatedTarget as Node | null))
			return;
		if (useShelfDropStore.getState().target === key) setShelfDropTarget(null);
	},
	onDrop: (event) => {
		if (!carriesBooks(event.dataTransfer.types)) return;
		event.preventDefault();
		setShelfDropTarget(null);
		startDrop(key, libraryId);
	},
});

/**
 * Sidebar shelf rows (and a shelf's "is any of" chip) take books dragged
 * from the grid. In a browser the targets hear the drag themselves; the
 * desktop drags books out as files, so the window's native drag reports
 * where the pointer is and the target under it takes the books. Mounted
 * once, by the sidebar.
 */
export const useShelfDropTargets = (
	libraryId: string | undefined,
): ((key: string) => ShelfDropTarget) => {
	const platform = usePlatform();
	const target = useShelfDropStore((state) => state.target);
	const acknowledged = useShelfDropStore((state) => state.acknowledged);
	const acknowledgedDelta = useShelfDropStore(
		(state) => state.acknowledgedDelta,
	);

	useEffect(() => {
		if (!platform.window.startDrag.isSome) return;
		let disposed = false;
		const unlisten = platform.window.onFileDrag((event) => {
			if (disposed || !dragOutGuard.active()) return;
			switch (event.type) {
				case "over":
					setShelfDropTarget(
						shelfDropTargetOf(document.elementFromPoint(event.x, event.y)),
					);
					return;
				case "drop": {
					const hit =
						event.position === undefined
							? null
							: shelfDropTargetOf(
									document.elementFromPoint(event.position.x, event.position.y),
								);
					const key = hit ?? consumeRecentShelfDropTarget();
					setShelfDropTarget(null);
					if (key === null) {
						setBooksDragging(false);
						return;
					}
					startDrop(key, libraryId);
					return;
				}
				case "leave":
					setShelfDropTarget(null);
					return;
				default:
					return;
			}
		});
		return () => {
			disposed = true;
			void unlisten.then((dispose) => dispose());
		};
	}, [platform, libraryId]);

	return (key) =>
		dropTarget(key, libraryId, target, acknowledged, acknowledgedDelta);
};

/** One more drop target, wherever it is drawn; the sidebar hears the desktop. */
export const useShelfDropTarget = (
	key: string,
	libraryId: string | undefined,
): ShelfDropTarget & { dragging: boolean } => {
	const target = useShelfDropStore((state) => state.target);
	const acknowledged = useShelfDropStore((state) => state.acknowledged);
	const acknowledgedDelta = useShelfDropStore(
		(state) => state.acknowledgedDelta,
	);
	const dragging = useShelfDropStore((state) => state.dragging);
	return {
		...dropTarget(key, libraryId, target, acknowledged, acknowledgedDelta),
		dragging,
	};
};

/** The books being dragged from the grid, by id; none between drags. */
export const useDraggedBooks = (): readonly string[] =>
	useShelfDropStore((state) => state.dragged);
