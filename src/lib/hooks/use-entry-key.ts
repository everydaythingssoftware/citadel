import { useRouterState } from "@tanstack/react-router";

/**
 * The history entry that is showing, by the key that scroll records and
 * "which row was opened" marks are kept under. In a browser it survives a
 * reload with the entry's state.
 */
export const useEntryKey = (): string =>
	useRouterState({
		select: (state) => state.location.state.__TSR_key ?? state.location.href,
	});
