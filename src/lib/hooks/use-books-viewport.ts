import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { LibraryBook } from "@/bindings";
import type { BookGridHandle } from "@/components/molecules/BookGrid";
import {
	type BookGridFilter,
	type PagedBookCache,
	serializeBookFilter,
} from "@/lib/book-page-cache";
import { useEntryScroll } from "@/lib/hooks/use-entry-scroll";
import { useLibraryKeymap } from "@/lib/hooks/use-library-keymap";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import type { OpenShelf } from "@/lib/hooks/use-open-shelf";
import type { TScrollRegion } from "@/lib/navigation";
import type { Option } from "@/lib/option";
import type { ShelfLayer } from "@/lib/shelf-layer";
import { closeBookDetails } from "@/stores/book-selection/store";
import { librarySearchInput } from "@/stores/library-view/search";
import {
	type ShelfEditDraft,
	setEditingShelfShown,
	setShelfLayer,
} from "@/stores/library-view/shelf-session";
import { useLibraryActions } from "@/stores/library/store";
import { useMenuRequests } from "@/stores/menu-requests/store";

export interface BooksViewportOptions {
	libraryReady: boolean;
	cache: PagedBookCache;
	filter: BookGridFilter;
	queryResolved: boolean;
	scrollRegion: TScrollRegion;
	books: (LibraryBook | undefined)[];
	drawerOpened: boolean;
	openShelf: Option<OpenShelf>;
	editingShelf: boolean;
	editingDraft: ShelfEditDraft | null;
	layerShelfId: string | null;
	sessionLayer: ShelfLayer;
	setQuery: (query: string) => void;
}

export interface BooksViewport {
	gridContainerRef: RefObject<HTMLDivElement | null>;
	gridHandleRef: RefObject<BookGridHandle | null>;
	gridStartOffset: number | undefined;
	onVisibleRangeChange: (start: number, end: number) => void;
	clearSearchText: () => void;
}

/**
 * The books page's scroll region and keyboard wiring: paged viewport
 * requests, entry scroll restoration, library flips, Find focus, and
 * clearing the active search.
 */
export const useBooksViewport = ({
	libraryReady,
	cache,
	filter,
	queryResolved,
	scrollRegion,
	books,
	drawerOpened,
	openShelf,
	editingShelf,
	editingDraft,
	layerShelfId,
	sessionLayer,
	setQuery,
}: BooksViewportOptions): BooksViewport => {
	const actions = useLibraryActions();
	const lastRangeRef = useRef({ start: 0, end: 0 });
	const lastCacheKeyRef = useRef(cache.key);
	// biome-ignore lint/correctness/useExhaustiveDependencies: cache.key/cache.generation are triggers — a new filter or an invalidation must refetch the pages behind the current viewport.
	useEffect(() => {
		if (!libraryReady) return;
		if (lastCacheKeyRef.current !== cache.key) {
			lastCacheKeyRef.current = cache.key;
			lastRangeRef.current = { start: 0, end: 0 };
		}
		const { start, end } = lastRangeRef.current;
		actions.setVisibleBookRange(start, end);
	}, [libraryReady, cache.key, cache.generation, actions]);

	const onVisibleRangeChange = useCallback(
		(start: number, end: number) => {
			lastRangeRef.current = { start, end };
			actions.setVisibleBookRange(start, end);
		},
		[actions],
	);

	const searchInputRef = librarySearchInput;
	const gridContainerRef = useRef<HTMLDivElement>(null);
	// Filled in by the virtualized BookGrid; lets keyboard selection scroll
	// rows into view even when their cards are not mounted.
	const gridHandleRef = useRef<BookGridHandle | null>(null);
	// Back returns the grid to where it was left; a new search, filter or
	// sort starts at the top. Generation bumps from same-key invalidations
	// (a mutation) share the key, so they keep the scroll.
	const { startOffset: gridStartOffset } = useEntryScroll({
		region: scrollRegion,
		elementRef: gridContainerRef,
		viewKey: cache.key,
		viewReady: queryResolved && cache.key === serializeBookFilter(filter),
		content: books,
	});

	// Reset scroll to top on a library flip: the flip swaps in a new
	// generation under the SAME filter key, so the reset above never fires
	// and the old offset would show placeholders below the incoming page 0.
	// The flip hook's layout effect lands before the generation-triggered
	// refetch above reads lastRangeRef (refetch the top viewport, not the
	// stale one).
	useOnLibraryFlip(
		useCallback(() => {
			if (gridContainerRef.current) {
				gridContainerRef.current.scrollTop = 0;
			}
			lastRangeRef.current = { start: 0, end: 0 };
		}, []),
	);

	// Edit > Find (⌘F): focus the search, once the page shows.
	const findPending = useMenuRequests((s) => s.findPending);
	useEffect(() => {
		if (!findPending) return;
		useMenuRequests.setState({ findPending: false });
		closeBookDetails();
		searchInputRef.current?.focus();
		searchInputRef.current?.select();
	}, [findPending]);

	const clearSearchText = () => {
		if (openShelf.isSome && editingShelf && editingDraft !== null) {
			setEditingShelfShown(openShelf.value.shelf.id, {
				...editingDraft.shown,
				query: "",
			});
			return;
		}
		if (layerShelfId !== null) {
			setShelfLayer(layerShelfId, { ...sessionLayer, query: "" });
			return;
		}
		setQuery("");
	};

	useLibraryKeymap({
		books,
		drawerOpened,
		searchInputRef,
		gridContainerRef,
		gridRef: gridHandleRef,
		onClearSearch: clearSearchText,
	});

	return {
		gridContainerRef,
		gridHandleRef,
		gridStartOffset,
		onVisibleRangeChange,
		clearSearchText,
	};
};
