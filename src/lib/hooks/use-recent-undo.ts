import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui";
import { inlineUndoLabel, inlineUndoShown } from "@/lib/undo-history";
import { undoLast, useUndoStore } from "@/stores/undo/store";

/** The page this hook last saw, across a leave and a remount. */
let lastSeenPage: string | null = null;

/**
 * The inline Undo confirmation, for every undoable action on a phone and
 * for those with their own confirmation elsewhere: stays visible until the
 * user taps Undo, dismisses it, performs a non-undoable action (which
 * clears history), or navigates to another page.
 */
export const useRecentUndo = (phone: boolean, navigationKey: string) => {
	const recent = useUndoStore((state) => state.recent);
	const [hiddenAt, setHiddenAt] = useState(() =>
		lastSeenPage !== null && lastSeenPage !== navigationKey ? Date.now() : 0,
	);
	const lastKey = useRef(navigationKey);

	useEffect(() => {
		lastSeenPage = navigationKey;
	}, [navigationKey]);

	useEffect(() => {
		if (lastKey.current === navigationKey) return;
		lastKey.current = navigationKey;
		setHiddenAt(Date.now());
	}, [navigationKey]);

	const visible = inlineUndoShown(recent, hiddenAt, phone);

	return {
		visible,
		label: recent ? inlineUndoLabel(recent.entry) : "",
		dismiss: () => setHiddenAt(Date.now()),
		undo: () => {
			undoLast().catch((error: unknown) => {
				console.error("Couldn't undo:", error);
				toast.show({
					title: "Couldn’t undo",
					message: error instanceof Error ? error.message : String(error),
				});
			});
		},
	};
};
