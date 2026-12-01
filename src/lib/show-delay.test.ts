import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShowDelay } from "@/lib/show-delay";

describe("createShowDelay", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	const setup = () => {
		const changes: boolean[] = [];
		const delay = createShowDelay({ delayMs: 500, warmMs: 1000 }, (shown) =>
			changes.push(shown),
		);
		return { delay, changes };
	};

	it("waits the delay the first time, and a quick release shows nothing", () => {
		const { delay, changes } = setup();
		delay.want();
		vi.advanceTimersByTime(400);
		delay.release();
		vi.advanceTimersByTime(1000);
		expect(changes).toEqual([]);

		delay.want();
		vi.advanceTimersByTime(500);
		expect(changes).toEqual([true]);
	});

	it("shows at once when asked again while warm", () => {
		const { delay, changes } = setup();
		delay.want();
		vi.advanceTimersByTime(500);
		delay.release();
		vi.advanceTimersByTime(900);
		delay.want();
		expect(changes).toEqual([true, false, true]);
	});

	it("waits again once the warm window has passed since the last hide", () => {
		const { delay, changes } = setup();
		delay.want();
		vi.advanceTimersByTime(500);
		delay.release();
		vi.advanceTimersByTime(900);
		delay.want();
		delay.release();
		vi.advanceTimersByTime(900);
		delay.want();
		expect(changes).toEqual([true, false, true, false, true]);

		delay.release();
		vi.advanceTimersByTime(1000);
		delay.want();
		vi.advanceTimersByTime(499);
		expect(changes).toHaveLength(6);
		vi.advanceTimersByTime(1);
		expect(changes.at(-1)).toBe(true);
	});
});
