import { useSyncExternalStore } from "react";

const COARSE_POINTER_QUERY = "(pointer: coarse)";

const supportsMatchMedia = (): boolean =>
	typeof window !== "undefined" && typeof window.matchMedia === "function";

const subscribe = (onChange: () => void): (() => void) => {
	if (!supportsMatchMedia()) return () => {};
	const query = window.matchMedia(COARSE_POINTER_QUERY);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
};

const getSnapshot = (): boolean =>
	supportsMatchMedia() && window.matchMedia(COARSE_POINTER_QUERY).matches;

const getServerSnapshot = (): boolean => false;

/**
 * Whether the primary pointer is coarse (touch): phones and tablets, live
 * under browser device emulation. SSR and jsdom without matchMedia say false,
 * where keyboard shortcuts make sense.
 */
export const useCoarsePointer = (): boolean =>
	useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
