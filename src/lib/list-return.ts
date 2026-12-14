/**
 * The way back from a subject's page to the list it was opened from. A list
 * row's link leaves on the page it opens how many history entries back the
 * list is; the page's section link ("Authors ›") then goes back that many,
 * so the list comes back as it was left. The number is a fact about the
 * history entry, kept by the router with the entry's state; everything here
 * is plain data-in/data-out.
 */

declare module "@tanstack/history" {
	interface HistoryState {
		/** How many history entries back the list this page was opened from is. */
		listBehind?: number;
	}
}

// A page reached from a list carries a small number: one per filter removed,
// at most. A wilder value is treated as absent rather than trusted.
const MAX_LIST_BEHIND = 1000;

/** How many entries back the list is, from a history entry's state. */
export const listBehindOf = (state: unknown): number | undefined => {
	if (state === null || typeof state !== "object") return undefined;
	const { listBehind } = state as { listBehind?: unknown };
	return typeof listBehind === "number" &&
		Number.isInteger(listBehind) &&
		listBehind >= 1 &&
		listBehind <= MAX_LIST_BEHIND
		? listBehind
		: undefined;
};

/**
 * The number a navigation leaves on the entry it arrives at: one that
 * replaces this entry keeps the list where it is; one that adds an entry
 * puts the list one further back. A page with no list behind it stays
 * without one.
 */
export const listBehindCarried = (
	listBehind: number | undefined,
	replaces: boolean,
): number | undefined => {
	if (listBehind === undefined) return undefined;
	return replaces ? listBehind : listBehind + 1;
};

/** What a list row's link leaves on the page it opens. */
export const LIST_ROW_OPENED = { listBehind: 1 } as const;

/**
 * A click on a link, for deciding whether the page may take its history
 * over: `button` is 0 for the primary button and for a key press.
 */
export interface LinkClick {
	button?: number;
	metaKey?: boolean;
	ctrlKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
}

/**
 * Whether a click opens its link in this tab, as a plain click does. A
 * click that asks for another tab, window or download (a modifier or the
 * middle button) is the browser's, and the page must leave it alone.
 */
export const opensInThisTab = (click: LinkClick): boolean =>
	(click.button ?? 0) === 0 &&
	!click.metaKey &&
	!click.ctrlKey &&
	!click.shiftKey &&
	!click.altKey;

/** The row of a list that opened a page, and the list's entry it was on. */
export interface ListRowOpened {
	/** The list's pathname, e.g. `/authors`. */
	listPath: string;
	/** The history entry the list was showing. */
	entryKey: string;
	/** The id of the row that was opened. */
	rowId: string;
}

/**
 * The row to mark current when a list comes back at `entryKey`: the one it
 * was opened from, if that was this list's entry.
 */
export const returnedRowId = (
	opened: ListRowOpened | null,
	listPath: string,
	entryKey: string,
): string | null =>
	opened !== null &&
	opened.listPath === listPath &&
	opened.entryKey === entryKey
		? opened.rowId
		: null;

/** Encodes a `ListRowOpened` record for sessionStorage across reloads. */
export const serializeListRowOpened = (opened: ListRowOpened): string =>
	JSON.stringify(opened);

/** Parses a stored `ListRowOpened` record; ignores malformed data. */
export const parseListRowOpened = (
	raw: string | null,
): ListRowOpened | null => {
	if (raw === null) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (parsed === null || typeof parsed !== "object") return null;
		const { listPath, entryKey, rowId } = parsed as Record<string, unknown>;
		if (
			typeof listPath !== "string" ||
			typeof entryKey !== "string" ||
			typeof rowId !== "string"
		)
			return null;
		return { listPath, entryKey, rowId };
	} catch {
		return null;
	}
};
