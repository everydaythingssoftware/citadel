/**
 * The search field of a book page, whose text lives in the URL. Typing
 * shows at once and reaches the URL after a pause, so the field is briefly
 * ahead of it; whenever it is not, it shows what the URL holds. Plain
 * data-in/data-out: the timer, the router and React stay outside.
 */

import { none, type Option, some } from "@/lib/option";

/**
 * How long the text must sit still before it is written to the URL, where
 * it becomes a new paged cache key (each distinct key costs backend
 * fetches).
 */
export const QUERY_DEBOUNCE_MS = 200;

export type QueryField =
	/** The field shows the URL's text. */
	| { kind: "clean" }
	/** Typed, and waiting for the pause before it is written. */
	| { kind: "typed"; text: string }
	/** Written; the URL has yet to show it. */
	| { kind: "sent"; text: string };

export const CLEAN_QUERY_FIELD: QueryField = { kind: "clean" };

/** What the field shows: its own text while it is ahead of the URL. */
export const queryFieldText = (field: QueryField, urlQuery: string): string =>
	field.kind === "clean" ? urlQuery : field.text;

/** The viewer typed: the text shows now and is written after the pause. */
export const typeQuery = (text: string): QueryField => ({
	kind: "typed",
	text,
});

/** Text typed that no navigation has written yet. */
export const unwrittenQuery = (field: QueryField): Option<string> =>
	field.kind === "typed" ? some(field.text) : none();

export interface SettledQuery {
	field: QueryField;
	/** The text to write to the URL, when it differs from what is there. */
	write: Option<string>;
}

/**
 * The pause ended, or the text is to take effect at once: typed text that
 * the URL doesn't hold is written; text it already holds needs no write.
 */
export const settleQuery = (
	field: QueryField,
	urlQuery: string,
): SettledQuery => {
	if (field.kind !== "typed") return { field, write: none() };
	return field.text === urlQuery
		? { field: CLEAN_QUERY_FIELD, write: none() }
		: { field: { kind: "sent", text: field.text }, write: some(field.text) };
};

/**
 * A navigation of the page's own (removing a filter, say) took the typed
 * text along in its search, so it needs no write of its own.
 */
export const carryQuery = (field: QueryField, urlQuery: string): QueryField => {
	if (field.kind !== "typed") return field;
	return field.text === urlQuery
		? CLEAN_QUERY_FIELD
		: { kind: "sent", text: field.text };
};

/**
 * The URL's text changed. Written text has arrived, or something else took
 * its place: either way the field shows the URL again. Text still being
 * typed stays, as it is newer than anything the URL holds.
 */
export const queryArrived = (field: QueryField): QueryField =>
	field.kind === "sent" ? CLEAN_QUERY_FIELD : field;

/**
 * The window went to another history entry by something other than the
 * field (Back, Forward, a link): text not yet written is dropped, so it
 * can never land on the entry that is showing now.
 */
export const leaveQuery = (): QueryField => CLEAN_QUERY_FIELD;
