import { useEffect } from "react";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { LibraryState, useLibraryStore } from "@/stores/library/store";
import { useSettings } from "@/stores/settings/store";
import { useShelves } from "@/stores/shelves/store";

/**
 * Loads the active library's shelves and keeps windows in step: another
 * desktop window (or browser tab) may have changed a shelf, so focus
 * refetches them.
 */
export const useShelvesSync = () => {
	const hydrated = useSettings((state) => state.hydrated);
	const selection = useLibrarySelection();
	const ready = useLibraryStore(
		(state) => state.libraryState === LibraryState.ready,
	);
	const libraryKey =
		!ready || !hydrated ? null : (selection.activeLibrary?.id ?? "served");

	useEffect(() => {
		if (!hydrated) return;
		void useShelves.getState().setLibrary(libraryKey);
	}, [hydrated, libraryKey]);

	useEffect(() => {
		const refresh = () => {
			const state = useShelves.getState();
			if (state.loaded && state.libraryId !== null) void state.refresh();
		};
		const onVisibility = () => {
			if (document.visibilityState === "visible") refresh();
		};
		window.addEventListener("focus", refresh);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			window.removeEventListener("focus", refresh);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, []);
};
