/**
 * Delayed, then instant: something asked for (a hint, a tooltip) shows only
 * after `delayMs`, so passing through doesn't flash it. Once it has shown,
 * we know the person wants it, so asking again within `warmMs` of it hiding
 * shows it at once. Each hide restarts that window.
 */
export interface ShowDelayTimings {
	delayMs: number;
	warmMs: number;
}

/**
 * Tooltips and the sidebar's shortcut digits: a second and a half to open,
 * then instant for a second after closing, so moving across adjacent controls
 * chains smoothly.
 */
export const HINT_TIMINGS = {
	delayMs: 1500,
	warmMs: 1000,
} as const satisfies ShowDelayTimings;

/**
 * A tooltip that explains or confirms what a click just did (why a control is
 * locked, "Copied") is waited for, so it comes sooner than a control's name.
 */
export const EXPLAINING_HINT_DELAY_MS = 200;

export interface ShowDelay {
	/** It is asked for: show after the delay, or at once while warm. */
	want: () => void;
	/** No longer asked for: hide, and stay warm for `warmMs` if it showed. */
	release: () => void;
	dispose: () => void;
}

export const createShowDelay = (
	{ delayMs, warmMs }: ShowDelayTimings,
	onShownChange: (shown: boolean) => void,
): ShowDelay => {
	let shown = false;
	let warm = false;
	let showTimer: ReturnType<typeof setTimeout> | undefined;
	let coolTimer: ReturnType<typeof setTimeout> | undefined;

	const show = () => {
		clearTimeout(coolTimer);
		warm = true;
		shown = true;
		onShownChange(true);
	};

	return {
		want: () => {
			clearTimeout(showTimer);
			if (shown) return;
			if (warm) show();
			else showTimer = setTimeout(show, delayMs);
		},
		release: () => {
			clearTimeout(showTimer);
			if (!shown) return;
			shown = false;
			onShownChange(false);
			coolTimer = setTimeout(() => {
				warm = false;
			}, warmMs);
		},
		dispose: () => {
			clearTimeout(showTimer);
			clearTimeout(coolTimer);
		},
	};
};
