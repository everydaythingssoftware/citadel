/**
 * When hints appear: tooltips and the sidebar's shortcut digits wait half a
 * second, and come back at once within a second of hiding, as macOS's do.
 */
export const HINT_TIMINGS = { delayMs: 500, warmMs: 1000 } as const;
