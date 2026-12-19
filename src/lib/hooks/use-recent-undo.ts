import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui";
import { undoConfirmationLabel } from "@/lib/undo-history";
import { undoLast, useUndoStore } from "@/stores/undo/store";

/** The page this hook last saw, across a leave and a remount. */
let lastSeenPage: string | null = null;

/**
 * The phone's inline Undo confirmation: stays visible until the user taps
 * Undo, dismisses it, performs a non-undoable action (which clears history),
 * or navigates to another page.
 */
export const useRecentUndo = (enabled: boolean, navigationKey: string) => {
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

	const visible = enabled && recent !== null && recent.at > hiddenAt;

	return {
		visible,
		label: recent ? undoConfirmationLabel(recent.entry.name) : "",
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
