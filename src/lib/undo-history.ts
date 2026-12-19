import { none, type Option, some } from "@/lib/option";

/**
 * One undo history for the library window, modelled on AppKit's
 * NSUndoManager: Edit > Undo and Redo always name the top entry ("Undo Mark
 * as Finished") and are disabled when there is none.
 *
 * The rule for every action that changes the library (or what the window
 * shows of it, like shelves): it does exactly one of two things.
 * - It registers an entry (a name, how to undo it, how to redo it), or
 * - it clears the history, the way `removeAllActions` does, because it can't
 *   be undone (deleting books, adding books, a library switch…).
 * Clearing is what keeps Undo honest: without it, Undo would offer to undo
 * something older across a change it can't see, against a library that has
 * moved on. A new action picks a side deliberately; doing neither is a bug.
 */
export interface UndoEntry {
	/** The action's name as the menu shows it after "Undo": "Mark as Finished". */
	readonly name: string;
	/**
	 * What the action did, said where it happened with Undo beside it, on
	 * every platform: for an action whose effect needs saying, such as
	 * excluding a source's books from a shelf.
	 */
	readonly confirmation?: string;
	undo(): Promise<void>;
	redo(): Promise<void>;
}

export interface UndoHistory {
	/** Oldest first; the last entry is what Undo undoes. */
	readonly undo: readonly UndoEntry[];
	/** Oldest first; the last entry is what Redo redoes. */
	readonly redo: readonly UndoEntry[];
}

const UNDO_CONFIRMATION: Readonly<Record<string, string>> = {
	"Mark as Finished": "Marked as finished",
	"Mark as Unfinished": "Marked as unfinished",
	"Add to Shelf": "Added to shelf",
	"Remove from Shelf": "Removed from shelf",
	"Leave Out of Shelf": "Excluded from shelf",
	"Exclude from Shelf": "Excluded from shelf",
	"Update Shelf": "Updated shelf",
	Include: "Included on shelf",
};

/** Sentence-case past-tense confirmation for the phone's bottom Undo pill. */
export const undoConfirmationLabel = (name: string): string =>
	UNDO_CONFIRMATION[name] ?? name;

/** The inline Undo's words for an entry: its own, or its name's. */
export const inlineUndoLabel = (entry: UndoEntry): string =>
	entry.confirmation ?? undoConfirmationLabel(entry.name);

/**
 * Whether the inline Undo shows: a phone confirms every undoable action
 * there; elsewhere only an entry with its own confirmation does. Either
 * way not once hidden (dismissed, or navigated away) since.
 */
export const inlineUndoShown = (
	recent: RecentUndo | null,
	hiddenAt: number,
	phone: boolean,
): boolean =>
	recent !== null &&
	recent.at > hiddenAt &&
	(phone || recent.entry.confirmation !== undefined);

/** How many steps Undo can go back, as NSUndoManager's levelsOfUndo. */
export const UNDO_LIMIT = 50;

/** How long a phone offers an inline Undo after an undoable action. */
export const RECENT_UNDO_MS = 8000;

/** The newest registered entry and when it was registered. */
export interface RecentUndo {
	readonly entry: UndoEntry;
	readonly at: number;
}

/**
 * Whether the phone's inline Undo stands: a new enough entry, not hidden
 * by navigating since.
 */
export const recentUndoShown = (
	recent: RecentUndo | null,
	now: number,
	hiddenAt = 0,
	duration = RECENT_UNDO_MS,
): boolean =>
	recent !== null &&
	recent.at > hiddenAt &&
	now >= recent.at &&
	now < recent.at + duration;

export const emptyUndoHistory: UndoHistory = { undo: [], redo: [] };

/** A new action: it goes on top, and whatever Redo had is gone. */
export const registerEntry = (
	history: UndoHistory,
	entry: UndoEntry,
): UndoHistory => ({
	undo: [...history.undo, entry].slice(-UNDO_LIMIT),
	redo: [],
});

export interface UndoStep {
	entry: UndoEntry;
	/** The history once the step has run. */
	history: UndoHistory;
}

/** The entry Undo runs, and the history after it (the entry moves to Redo). */
export const undoStep = (history: UndoHistory): Option<UndoStep> => {
	const entry = history.undo.at(-1);
	if (entry === undefined) return none();
	return some({
		entry,
		history: {
			undo: history.undo.slice(0, -1),
			redo: [...history.redo, entry],
		},
	});
};

/** The entry Redo runs, and the history after it (the entry moves to Undo). */
export const redoStep = (history: UndoHistory): Option<UndoStep> => {
	const entry = history.redo.at(-1);
	if (entry === undefined) return none();
	return some({
		entry,
		history: {
			undo: [...history.undo, entry],
			redo: history.redo.slice(0, -1),
		},
	});
};

/** "Undo Mark as Finished", or null when there is nothing to undo. */
export const undoTitle = (history: UndoHistory): string | null => {
	const entry = history.undo.at(-1);
	return entry === undefined ? null : `Undo ${entry.name}`;
};

/** "Redo Mark as Finished", or null when there is nothing to redo. */
export const redoTitle = (history: UndoHistory): string | null => {
	const entry = history.redo.at(-1);
	return entry === undefined ? null : `Redo ${entry.name}`;
};

/**
 * Mark as Finished / Unfinished as an undo entry over the books it changed,
 * which were all the other way before: Undo flips them back, Redo sets them
 * again. `apply` writes the flag for a set of books.
 */
export const finishedEntry = (
	ids: readonly string[],
	finished: boolean,
	apply: (ids: readonly string[], finished: boolean) => Promise<void>,
): UndoEntry => ({
	name: finished ? "Mark as Finished" : "Mark as Unfinished",
	undo: () => apply(ids, !finished),
	redo: () => apply(ids, finished),
});
