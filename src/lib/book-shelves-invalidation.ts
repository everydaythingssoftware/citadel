import { useLibraryStore } from "@/stores/library/store";
import { useShelves } from "@/stores/shelves/store";
import { useSources } from "@/stores/sources/store";

/**
 * Calls `onChange` whenever the shelves holding a book may have changed:
 * a shelf's rules or its Always include and Exclude lists, a source's
 * matches, a library write (the grid's own invalidation), or the window
 * coming back into focus. Returns the unsubscribe.
 */
export const subscribeBookShelvesInvalidation = (
	onChange: () => void,
): (() => void) => {
	const unsubscribeShelves = useShelves.subscribe((state, previous) => {
		if (state.shelves !== previous.shelves) onChange();
	});
	const unsubscribeSources = useSources.subscribe((state, previous) => {
		if (state.byShelf !== previous.byShelf) onChange();
	});
	const unsubscribeBooks = useLibraryStore.subscribe((state, previous) => {
		if (state.bookCache.generation !== previous.bookCache.generation)
			onChange();
	});
	const onVisibility = () => {
		if (document.visibilityState === "visible") onChange();
	};
	window.addEventListener("focus", onChange);
	document.addEventListener("visibilitychange", onVisibility);
	return () => {
		unsubscribeShelves();
		unsubscribeSources();
		unsubscribeBooks();
		window.removeEventListener("focus", onChange);
		document.removeEventListener("visibilitychange", onVisibility);
	};
};
