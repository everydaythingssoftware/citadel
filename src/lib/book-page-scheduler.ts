/**
 * Viewport-driven page fetch scheduler for the virtualized book grid.
 *
 * Fast scrollbar drags, track clicks, and smooth wheel flings across large
 * libraries fire dozens of range updates per second. This module keeps visible
 * pages responsive by:
 * - waiting briefly for rapid jumps or high-velocity scrolling to settle
 *   before hitting the network,
 * - prioritizing visible pages ahead of ±1 prefetch padding,
 * - capping concurrent viewport fetches,
 * - aborting in-flight fetches that the viewport has already left behind, and
 * - never re-dispatching a failed page in a tight loop.
 */

import { BOOK_PAGE_SIZE, pagesCoveringRange } from "@/lib/book-page-cache";

export const DEFAULT_VIEWPORT_CONCURRENCY = 2;
export const DEFAULT_SCROLL_SETTLE_MS = 100;
export const DEFAULT_RAPID_SCROLL_WINDOW_MS = 120;

export interface ViewportPages {
	visible: number[];
	padding: number[];
}

/**
 * Splits a visible item range into the pages covering the visible viewport and
 * adjacent prefetch padding pages once the viewport is within half a page of a
 * page boundary. Returns no padding while `total` is unknown so initial loads
 * and filter changes never fire a speculative page-1 fetch before page 0 lands.
 */
export const splitViewportPages = (
	start: number,
	end: number,
	pageSize: number = BOOK_PAGE_SIZE,
	total: number | null = null,
): ViewportPages => {
	const visible = pagesCoveringRange(start, end, pageSize, total);
	if (total === null) {
		return { visible, padding: [] };
	}
	const prefetchMargin = Math.ceil(pageSize / 2);
	const padded = pagesCoveringRange(
		start - prefetchMargin,
		end + prefetchMargin,
		pageSize,
		total,
	);
	const visibleSet = new Set(visible);
	const padding = padded.filter((page) => !visibleSet.has(page));
	return { visible, padding };
};

/**
 * True when the viewport jumped more than one page away from the last settled
 * viewport (e.g. scrollbar drag or Home/End jump), as opposed to steady
 * adjacent scrolling.
 */
export const isViewportJump = (
	visible: readonly number[],
	previousVisible: readonly number[],
): boolean => {
	if (visible.length === 0 || previousVisible.length === 0) return false;
	let minDistance = Number.POSITIVE_INFINITY;
	for (const nextPage of visible) {
		for (const prevPage of previousVisible) {
			const distance = Math.abs(nextPage - prevPage);
			if (distance < minDistance) minDistance = distance;
		}
	}
	return minDistance > 1;
};

const samePages = (a: readonly number[], b: readonly number[]): boolean =>
	a.length === b.length && a.every((value, index) => value === b[index]);

export interface DispatchSelectionInput {
	visible: readonly number[];
	padding: readonly number[];
	isLoaded: (pageIndex: number) => boolean;
	inFlight: ReadonlySet<number>;
	failed?: ReadonlySet<number>;
	maxConcurrency: number;
}

/**
 * Chooses the next viewport pages to dispatch right now. Visible pages always
 * go first; padding pages wait until every visible page is loaded so they
 * never compete with what the user is looking at.
 */
export const pickNextPagesToDispatch = ({
	visible,
	padding,
	isLoaded,
	inFlight,
	failed,
	maxConcurrency,
}: DispatchSelectionInput): number[] => {
	const availableSlots = maxConcurrency - inFlight.size;
	if (availableSlots <= 0) return [];

	const isPendingOrDone = (page: number): boolean =>
		isLoaded(page) || inFlight.has(page) || (failed?.has(page) ?? false);

	const missingVisible = visible.filter((page) => !isPendingOrDone(page));
	if (missingVisible.length > 0) {
		return missingVisible.slice(0, availableSlots);
	}

	const visibleInFlight = visible.some((page) => inFlight.has(page));
	if (visibleInFlight) return [];

	const missingPadding = padding.filter((page) => !isPendingOrDone(page));
	return missingPadding.slice(0, availableSlots);
};

export const isAbortError = (error: unknown): boolean => {
	if (error instanceof DOMException) return error.name === "AbortError";
	return error instanceof Error && error.name === "AbortError";
};

export interface BookPageSchedulerOptions {
	maxConcurrency?: number;
	settleMs?: number;
	rapidScrollWindowMs?: number;
	isPageLoaded: (contextKey: string, pageIndex: number) => boolean;
	/**
	 * Fetches a single page. Resolves to `true` if the page committed into the
	 * cache, or `false` if it failed, aborted, or bailed out.
	 */
	fetchPage: (
		contextKey: string,
		pageIndex: number,
		signal: AbortSignal,
	) => Promise<boolean>;
	now?: () => number;
	setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
	clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface BookPageScheduler {
	setViewport: (
		contextKey: string,
		visible: readonly number[],
		padding: readonly number[],
	) => void;
	isRelevant: (contextKey: string, pageIndex: number) => boolean;
	cancelAll: () => void;
}

export const createBookPageScheduler = ({
	maxConcurrency = DEFAULT_VIEWPORT_CONCURRENCY,
	settleMs = DEFAULT_SCROLL_SETTLE_MS,
	rapidScrollWindowMs = DEFAULT_RAPID_SCROLL_WINDOW_MS,
	isPageLoaded,
	fetchPage,
	now = () => Date.now(),
	setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
	clearTimer = (id) => globalThis.clearTimeout(id),
}: BookPageSchedulerOptions): BookPageScheduler => {
	let currentContextKey: string | null = null;
	let currentVisible: readonly number[] = [];
	let currentPadding: readonly number[] = [];
	let settledVisible: readonly number[] = [];
	let lastViewportChangeAt: number | null = null;
	let settleTimer: ReturnType<typeof setTimeout> | null = null;
	const inFlight = new Map<number, AbortController>();
	const failedPages = new Set<number>();

	const clearSettleTimer = (): void => {
		if (settleTimer !== null) {
			clearTimer(settleTimer);
			settleTimer = null;
		}
	};

	const abortAllInFlight = (): void => {
		for (const controller of inFlight.values()) {
			controller.abort();
		}
		inFlight.clear();
	};

	const pump = (): void => {
		const contextKey = currentContextKey;
		if (contextKey === null) return;
		if (settleTimer !== null) return;

		const inFlightSet = new Set(inFlight.keys());
		const nextPages = pickNextPagesToDispatch({
			visible: currentVisible,
			padding: currentPadding,
			isLoaded: (page) => isPageLoaded(contextKey, page),
			inFlight: inFlightSet,
			failed: failedPages,
			maxConcurrency,
		});

		for (const pageIndex of nextPages) {
			const controller = new AbortController();
			inFlight.set(pageIndex, controller);
			void fetchPage(contextKey, pageIndex, controller.signal)
				.then((committed) => {
					if (
						(!committed || !isPageLoaded(contextKey, pageIndex)) &&
						!controller.signal.aborted
					) {
						if (currentContextKey === contextKey) {
							failedPages.add(pageIndex);
						}
					}
				})
				.catch(() => {
					if (!controller.signal.aborted && currentContextKey === contextKey) {
						failedPages.add(pageIndex);
					}
				})
				.finally(() => {
					if (inFlight.get(pageIndex) === controller) {
						inFlight.delete(pageIndex);
					}
					if (!controller.signal.aborted && currentContextKey === contextKey) {
						pump();
					}
				});
		}
	};

	return {
		setViewport: (contextKey, visible, padding) => {
			const isNewContext = contextKey !== currentContextKey;
			if (isNewContext) {
				clearSettleTimer();
				abortAllInFlight();
				failedPages.clear();
				currentContextKey = contextKey;
				currentVisible = [];
				currentPadding = [];
				settledVisible = [];
				lastViewportChangeAt = null;
			} else if (
				samePages(visible, currentVisible) &&
				samePages(padding, currentPadding)
			) {
				return;
			}

			const wanted = new Set<number>([...visible, ...padding]);
			for (const [pageIndex, controller] of inFlight) {
				if (!wanted.has(pageIndex)) {
					controller.abort();
					inFlight.delete(pageIndex);
				}
			}

			const timestamp = now();
			const visibleChanged = !samePages(visible, currentVisible);
			const isRapidScroll =
				lastViewportChangeAt !== null &&
				timestamp - lastViewportChangeAt < rapidScrollWindowMs;
			if (visibleChanged) {
				lastViewportChangeAt = timestamp;
			}

			currentVisible = visible;
			currentPadding = padding;

			const hasMissingVisible = visible.some(
				(page) =>
					!isPageLoaded(contextKey, page) &&
					!inFlight.has(page) &&
					!failedPages.has(page),
			);
			const shouldDefer =
				!isNewContext &&
				settleMs > 0 &&
				hasMissingVisible &&
				(settleTimer !== null ||
					isRapidScroll ||
					isViewportJump(visible, settledVisible));

			if (shouldDefer) {
				clearSettleTimer();
				settleTimer = setTimer(() => {
					settleTimer = null;
					settledVisible = currentVisible;
					pump();
				}, settleMs);
				return;
			}

			clearSettleTimer();
			settledVisible = visible;
			pump();
		},

		isRelevant: (contextKey, pageIndex) =>
			contextKey === currentContextKey &&
			(currentVisible.includes(pageIndex) ||
				currentPadding.includes(pageIndex)),

		cancelAll: () => {
			clearSettleTimer();
			abortAllInFlight();
			failedPages.clear();
			currentContextKey = null;
			currentVisible = [];
			currentPadding = [];
			settledVisible = [];
			lastViewportChangeAt = null;
		},
	};
};
