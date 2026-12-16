import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createBookPageScheduler,
	isViewportJump,
	pickNextPagesToDispatch,
	splitViewportPages,
} from "./book-page-scheduler";

interface DeferredFetch {
	contextKey: string;
	pageIndex: number;
	signal: AbortSignal;
	resolve: (committed?: boolean) => void;
}

const createHarness = (options?: {
	maxConcurrency?: number;
	settleMs?: number;
	rapidScrollWindowMs?: number;
}) => {
	const loaded = new Set<string>();
	const fetches: DeferredFetch[] = [];
	const scheduler = createBookPageScheduler({
		maxConcurrency: options?.maxConcurrency ?? 2,
		settleMs: options?.settleMs ?? 100,
		rapidScrollWindowMs: options?.rapidScrollWindowMs ?? 120,
		isPageLoaded: (contextKey, pageIndex) =>
			loaded.has(`${contextKey}:${pageIndex}`),
		fetchPage: (contextKey, pageIndex, signal) =>
			new Promise<boolean>((resolve) => {
				fetches.push({
					contextKey,
					pageIndex,
					signal,
					resolve: (committed = true) => {
						if (committed && !signal.aborted) {
							loaded.add(`${contextKey}:${pageIndex}`);
						}
						resolve(committed && !signal.aborted);
					},
				});
			}),
	});
	return { scheduler, fetches, loaded };
};

describe("splitViewportPages", () => {
	it("holds padding while total is unknown so page 1 is not fetched blindly", () => {
		expect(splitViewportPages(0, 29, 150, null)).toEqual({
			visible: [0],
			padding: [],
		});
		expect(splitViewportPages(0, 120, 150, null)).toEqual({
			visible: [0],
			padding: [],
		});
	});

	it("prefetches adjacent pages only within half a page of the boundary", () => {
		expect(splitViewportPages(0, 29, 100, 500)).toEqual({
			visible: [0],
			padding: [],
		});
		expect(splitViewportPages(0, 60, 100, 500)).toEqual({
			visible: [0],
			padding: [1],
		});
		expect(splitViewportPages(190, 220, 100, 500)).toEqual({
			visible: [1, 2],
			padding: [],
		});
		expect(splitViewportPages(140, 260, 100, 500)).toEqual({
			visible: [1, 2],
			padding: [0, 3],
		});
		expect(splitViewportPages(420, 460, 100, 500)).toEqual({
			visible: [4],
			padding: [3],
		});
	});
});

describe("isViewportJump", () => {
	it("treats empty history and adjacent movement as non-jumps", () => {
		expect(isViewportJump([0], [])).toBe(false);
		expect(isViewportJump([1], [0])).toBe(false);
		expect(isViewportJump([1, 2], [0, 1])).toBe(false);
		expect(isViewportJump([2], [1])).toBe(false);
	});

	it("treats skipping more than one page as a jump", () => {
		expect(isViewportJump([3], [0])).toBe(true);
		expect(isViewportJump([549], [0])).toBe(true);
		expect(isViewportJump([0], [549])).toBe(true);
	});
});

describe("pickNextPagesToDispatch", () => {
	it("dispatches visible pages first and holds padding until visible pages finish", () => {
		expect(
			pickNextPagesToDispatch({
				visible: [5],
				padding: [4, 6],
				isLoaded: () => false,
				inFlight: new Set(),
				maxConcurrency: 2,
			}),
		).toEqual([5]);

		expect(
			pickNextPagesToDispatch({
				visible: [5],
				padding: [4, 6],
				isLoaded: () => false,
				inFlight: new Set([5]),
				maxConcurrency: 2,
			}),
		).toEqual([]);

		expect(
			pickNextPagesToDispatch({
				visible: [5],
				padding: [4, 6],
				isLoaded: (page) => page === 5,
				inFlight: new Set(),
				maxConcurrency: 2,
			}),
		).toEqual([4, 6]);
	});
});

const flushMicrotasks = async (): Promise<void> => {
	for (let i = 0; i < 4; i++) {
		await Promise.resolve();
	}
};

describe("createBookPageScheduler", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("fetches initial visible pages immediately, then padding once visible lands", async () => {
		const { scheduler, fetches } = createHarness();
		scheduler.setViewport("1:all", [0], [1]);

		expect(fetches.map((f) => f.pageIndex)).toEqual([0]);
		fetches[0]?.resolve();
		await flushMicrotasks();

		expect(fetches.map((f) => f.pageIndex)).toEqual([0, 1]);
	});

	it("fires zero mid-scroll requests during a fast scrollbar drag and fetches only the settled page", async () => {
		const { scheduler, fetches } = createHarness({ settleMs: 100 });

		scheduler.setViewport("1:all", [0], [1]);
		fetches[0]?.resolve();
		await flushMicrotasks();
		fetches[1]?.resolve();
		await flushMicrotasks();
		fetches.length = 0;

		vi.advanceTimersByTime(500);

		// Rapid drag across 550 pages, including 1-page intermediate steps while dragging.
		scheduler.setViewport("1:all", [12], [11, 13]);
		vi.advanceTimersByTime(16);
		scheduler.setViewport("1:all", [13], [12, 14]);
		vi.advanceTimersByTime(16);
		scheduler.setViewport("1:all", [250], [249, 251]);
		vi.advanceTimersByTime(16);
		scheduler.setViewport("1:all", [549], [548]);

		expect(fetches).toHaveLength(0);

		vi.advanceTimersByTime(99);
		expect(fetches).toHaveLength(0);

		vi.advanceTimersByTime(1);
		expect(fetches.map((f) => f.pageIndex)).toEqual([549]);

		fetches[0]?.resolve();
		await flushMicrotasks();
		expect(fetches.map((f) => f.pageIndex)).toEqual([549, 548]);
	});

	it("defers smooth-scrolling that steps 1 page per animation frame until it settles", async () => {
		const { scheduler, fetches } = createHarness({
			settleMs: 100,
			rapidScrollWindowMs: 120,
		});

		scheduler.setViewport("1:all", [0], [1]);
		fetches[0]?.resolve();
		await flushMicrotasks();
		fetches[1]?.resolve();
		await flushMicrotasks();
		fetches.length = 0;

		vi.advanceTimersByTime(500);

		// Simulate smooth-scrolling 1 page per 16ms frame from page 1 to page 50.
		for (let page = 1; page <= 50; page++) {
			scheduler.setViewport("1:all", [page], [page - 1, page + 1]);
			vi.advanceTimersByTime(16);
		}

		// Page 1 was already loaded (so page 2 was requested as padding), then
		// every rapid uncached step deferred instead of firing 49 queries.
		expect(fetches.length).toBeLessThanOrEqual(1);

		vi.advanceTimersByTime(100);
		expect(fetches.at(-1)?.pageIndex).toBe(50);
	});

	it("fetches immediately with no delay during calm 1-page scrolling", async () => {
		const { scheduler, fetches } = createHarness({
			settleMs: 100,
			rapidScrollWindowMs: 120,
		});

		scheduler.setViewport("1:all", [0], [1]);
		fetches[0]?.resolve();
		await flushMicrotasks();
		fetches[1]?.resolve();
		await flushMicrotasks();
		fetches.length = 0;

		// Pause longer than rapidScrollWindowMs before scrolling down one page.
		vi.advanceTimersByTime(300);
		scheduler.setViewport("1:all", [1, 2], [0, 3]);
		expect(fetches.map((f) => f.pageIndex)).toEqual([2]);
	});

	it("never re-dispatches a failed page in a retry loop", async () => {
		const { scheduler, fetches } = createHarness();

		scheduler.setViewport("1:all", [0], [1]);
		expect(fetches.map((f) => f.pageIndex)).toEqual([0]);

		// Simulate a network/server error (committed = false).
		fetches[0]?.resolve(false);
		await flushMicrotasks();

		// Page 0 must not be retried in a loop; padding page 1 can still be attempted once.
		expect(fetches.filter((f) => f.pageIndex === 0)).toHaveLength(1);
	});

	it("aborts in-flight requests when the viewport jumps away or the context changes", () => {
		const { scheduler, fetches } = createHarness({ settleMs: 100 });

		scheduler.setViewport("1:all", [0], [1]);
		expect(fetches).toHaveLength(1);
		const page0 = fetches[0];
		expect(page0?.signal.aborted).toBe(false);

		// Jump far away: page 0 is no longer wanted and gets aborted immediately.
		scheduler.setViewport("1:all", [500], [499, 501]);
		expect(page0?.signal.aborted).toBe(true);
		expect(fetches).toHaveLength(1);

		// Wait for settle so page 500 starts.
		vi.advanceTimersByTime(100);
		expect(fetches.map((f) => f.pageIndex)).toEqual([0, 500]);
		const page500 = fetches[1];

		// Filter change (new context key): aborts page 500 and fetches new page 0 immediately.
		scheduler.setViewport("2:filtered", [0], [1]);
		expect(page500?.signal.aborted).toBe(true);
		expect(fetches.map((f) => `${f.contextKey}:${f.pageIndex}`)).toEqual([
			"1:all:0",
			"1:all:500",
			"2:filtered:0",
		]);
	});

	it("reports viewport relevance accurately for gating thumbnail fetches", () => {
		const { scheduler } = createHarness();
		scheduler.setViewport("1:all", [10], [9, 11]);
		expect(scheduler.isRelevant("1:all", 10)).toBe(true);
		expect(scheduler.isRelevant("1:all", 9)).toBe(true);
		expect(scheduler.isRelevant("1:all", 11)).toBe(true);
		expect(scheduler.isRelevant("1:all", 20)).toBe(false);
		expect(scheduler.isRelevant("2:other", 10)).toBe(false);
	});
});
