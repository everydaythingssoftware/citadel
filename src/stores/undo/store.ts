import { create } from "zustand";
import type { Option } from "@/lib/option";
import {
	emptyUndoHistory,
	type RecentUndo,
	redoStep,
	registerEntry,
	type UndoEntry,
	type UndoHistory,
	type UndoStep,
	undoStep,
} from "@/lib/undo-history";

interface UndoState {
	history: UndoHistory;
	/** An undo or redo is still writing: the next one waits its turn. */
	running: boolean;
	/** The newest registered entry, for the phone's inline Undo. */
	recent: RecentUndo | null;
}

/**
 * The library window's undo history (`src/lib/undo-history.ts` has the
 * rule every library change follows: register an entry or clear).
 */
export const useUndoStore = create<UndoState>(() => ({
	history: emptyUndoHistory,
	running: false,
	recent: null,
}));

export const registerUndo = (entry: UndoEntry) =>
	useUndoStore.setState((state) => ({
		history: registerEntry(state.history, entry),
		recent: { entry, at: Date.now() },
	}));

/** For a change that can't be undone: Undo must not reach back past it. */
export const clearUndoHistory = () => {
	const { history, recent } = useUndoStore.getState();
	if (history !== emptyUndoHistory || recent !== null)
		useUndoStore.setState({ history: emptyUndoHistory, recent: null });
};

const run = async (
	step: (history: UndoHistory) => Option<UndoStep>,
	direction: "undo" | "redo",
): Promise<void> => {
	const { history, running } = useUndoStore.getState();
	if (running) return;
	const next = step(history);
	if (!next.isSome) return;
	useUndoStore.setState({
		history: next.value.history,
		running: true,
		recent: null,
	});
	try {
		await next.value.entry[direction]();
	} catch (error) {
		// Half undone: the entries below no longer describe the library.
		useUndoStore.setState({ history: emptyUndoHistory, recent: null });
		throw error;
	} finally {
		useUndoStore.setState({ running: false });
	}
};

export const undoLast = (): Promise<void> => run(undoStep, "undo");
export const redoLast = (): Promise<void> => run(redoStep, "redo");

/**
 * Undoes this entry from where its action happened (an Undo beside it): as
 * Edit > Undo when it is the top entry, so Redo follows; otherwise on its
 * own, leaving the history as it is.
 */
export const undoEntry = (entry: UndoEntry): Promise<void> =>
	useUndoStore.getState().history.undo.at(-1) === entry
		? undoLast()
		: entry.undo();
