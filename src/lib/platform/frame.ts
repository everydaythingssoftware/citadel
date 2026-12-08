import type { OperatingSystem } from "./os";

/**
 * The window frame Citadel draws around the library: each platform's own
 * way of showing where you are and what you can do there. The places,
 * filters and history inside are the same in both; only the frame differs.
 */
export const FRAME = {
	mac: "mac",
	windows: "windows",
} as const;

export type Frame = (typeof FRAME)[keyof typeof FRAME];

/** A development build can show either frame on any computer. */
export const FRAME_OVERRIDE_KEY = "citadel.frame";

const isFrame = (value: unknown): value is Frame =>
	value === FRAME.mac || value === FRAME.windows;

/**
 * Windows gets its own frame on the desktop; everywhere else, the browser
 * included, gets the Mac's.
 */
export const frameFor = ({
	os,
	desktop,
	override,
}: {
	os: OperatingSystem;
	desktop: boolean;
	override?: unknown;
}): Frame => {
	if (isFrame(override)) return override;
	return desktop && os === "windows" ? FRAME.windows : FRAME.mac;
};

export const frameOverride = (): unknown => {
	if (!import.meta.env.DEV || typeof window === "undefined") return undefined;
	try {
		return window.localStorage.getItem(FRAME_OVERRIDE_KEY);
	} catch {
		return undefined;
	}
};
