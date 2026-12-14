import { useElementScrollRestoration } from "@tanstack/react-router";
import {
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useEntryKey } from "@/lib/hooks/use-entry-key";
import {
	arrivalScrollOffset,
	mountScrollOffset,
	type TScrollRegion,
} from "@/lib/navigation";

interface EntryScrollOptions {
	region: TScrollRegion;
	elementRef: RefObject<HTMLElement | null>;
	/** Identifies what the region shows; a new view starts at the top. */
	viewKey: string;
	/** True once the region holds the current view's content. */
	viewReady: boolean;
	/** Changes whenever the region's content (and so its height) does. */
	content: unknown;
}

interface EntryScroll {
	/** Where a virtualized list in the region should start when it mounts. */
	startOffset: number | undefined;
}

/**
 * Keeps a scroll region where its history entry left it. Arriving at an
 * entry — opening the page, or going Back to another view of it — returns
 * the region to its recorded offset (or the top of a new entry) once that
 * entry's content is in; a new view within the same entry starts at the top.
 * A new entry that shows the view already on screen leaves the region alone.
 *
 * A region that mounts at an entry with no record starts at the top even
 * if a view is already showing: it is the page's own scroller (a list's
 * rows share it), and the page that left it may have scrolled it. Where the
 * region is the view's own element, as the book grid's is, it is at the top
 * already.
 */
export const useEntryScroll = ({
	region,
	elementRef,
	viewKey,
	viewReady,
	content,
}: EntryScrollOptions): EntryScroll => {
	const entryKey = useEntryKey();
	const recorded = useElementScrollRestoration({ id: region })?.scrollY;

	const [startOffset] = useState(recorded);
	const pendingRef = useRef<number | null>(mountScrollOffset(recorded));
	const arrivedAtRef = useRef(entryKey);
	const viewKeyRef = useRef(viewKey);

	const viewReadyRef = useRef(viewReady);
	viewReadyRef.current = viewReady;

	useLayoutEffect(() => {
		if (arrivedAtRef.current === entryKey) return;
		arrivedAtRef.current = entryKey;
		pendingRef.current = arrivalScrollOffset(recorded, viewReadyRef.current);
	}, [entryKey, recorded]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: content is a trigger — the region's height follows it.
	useLayoutEffect(() => {
		const offset = pendingRef.current;
		if (offset === null || !viewReady || !elementRef.current) return;
		pendingRef.current = null;
		elementRef.current.scrollTop = offset;
	}, [viewReady, content, elementRef]);

	useEffect(() => {
		if (viewKeyRef.current === viewKey) return;
		viewKeyRef.current = viewKey;
		if (pendingRef.current !== null) return;
		if (elementRef.current) elementRef.current.scrollTop = 0;
	}, [viewKey, elementRef]);

	return { startOffset };
};
