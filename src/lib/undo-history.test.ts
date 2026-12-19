import { describe, expect, it, vi } from "vitest";
import { unwrap } from "@/lib/option";
import {
	emptyUndoHistory,
	finishedEntry,
	inlineUndoLabel,
	inlineUndoShown,
	RECENT_UNDO_MS,
	recentUndoShown,
	redoStep,
	redoTitle,
	registerEntry,
	UNDO_LIMIT,
	type UndoEntry,
	undoStep,
	undoTitle,
} from "./undo-history";

const entry = (name: string): UndoEntry => ({
	name,
	undo: async () => {},
	redo: async () => {},
});

describe("undo history", () => {
	it("names nothing, so Undo and Redo are disabled, when empty", () => {
		expect(undoTitle(emptyUndoHistory)).toBeNull();
		expect(redoTitle(emptyUndoHistory)).toBeNull();
		expect(undoStep(emptyUndoHistory).isSome).toBe(false);
		expect(redoStep(emptyUndoHistory).isSome).toBe(false);
	});

	it("names the top entry", () => {
		const history = registerEntry(
			registerEntry(emptyUndoHistory, entry("Mark as Unfinished")),
			entry("Mark as Finished"),
		);
		expect(undoTitle(history)).toBe("Undo Mark as Finished");
		expect(redoTitle(history)).toBeNull();
	});

	it("moves an undone entry to Redo and back", () => {
		const marked = registerEntry(emptyUndoHistory, entry("Mark as Finished"));
		const undone = unwrap(undoStep(marked));
		expect(undone.entry.name).toBe("Mark as Finished");
		expect(undoTitle(undone.history)).toBeNull();
		expect(redoTitle(undone.history)).toBe("Redo Mark as Finished");
		const redone = unwrap(redoStep(undone.history));
		expect(undoTitle(redone.history)).toBe("Undo Mark as Finished");
		expect(redoTitle(redone.history)).toBeNull();
	});

	it("drops Redo when a new action is registered", () => {
		const undone = unwrap(
			undoStep(registerEntry(emptyUndoHistory, entry("Mark as Finished"))),
		);
		const next = registerEntry(undone.history, entry("Mark as Unfinished"));
		expect(redoTitle(next)).toBeNull();
		expect(undoTitle(next)).toBe("Undo Mark as Unfinished");
	});

	it(`keeps the last ${UNDO_LIMIT} steps`, () => {
		let history = emptyUndoHistory;
		for (let step = 0; step < UNDO_LIMIT + 5; step++)
			history = registerEntry(history, entry(`Step ${step}`));
		expect(history.undo).toHaveLength(UNDO_LIMIT);
		expect(history.undo[0]?.name).toBe("Step 5");
	});
});

describe("finishedEntry", () => {
	it("flips the books back on Undo, and sets them again on Redo", async () => {
		const apply = vi.fn(
			async (_ids: readonly string[], _finished: boolean) => {},
		);
		const marked = finishedEntry(["a", "b"], true, apply);
		expect(marked.name).toBe("Mark as Finished");
		await marked.undo();
		expect(apply.mock.calls).toEqual([[["a", "b"], false]]);
		apply.mockClear();
		await marked.redo();
		expect(apply.mock.calls).toEqual([[["a", "b"], true]]);
	});

	it("names the unfinishing", () => {
		expect(finishedEntry([], false, async () => {}).name).toBe(
			"Mark as Unfinished",
		);
	});
});

describe("the recent undo", () => {
	const recent = { entry: entry("Remove from Shelf"), at: 1000 };

	it("shows for eight seconds after it registered", () => {
		expect(recentUndoShown(recent, 1000)).toBe(true);
		expect(recentUndoShown(recent, 1000 + RECENT_UNDO_MS - 1)).toBe(true);
		expect(recentUndoShown(recent, 1000 + RECENT_UNDO_MS)).toBe(false);
		expect(recentUndoShown(recent, 999)).toBe(false);
	});

	it("hides when nothing is recent or the page moved after it", () => {
		expect(recentUndoShown(null, 2000)).toBe(false);
		expect(recentUndoShown(recent, 2000, 1500)).toBe(false);
		expect(recentUndoShown(recent, 2000, 500)).toBe(true);
	});
});

describe("the inline undo", () => {
	const plain = { entry: entry("Remove from Shelf"), at: 1000 };
	const confirmed = {
		entry: {
			...entry("Exclude from Shelf"),
			confirmation: "Excluded from “t1”. Your Hardcover list is unchanged.",
		},
		at: 1000,
	};

	it("shows every undoable action on a phone", () => {
		expect(inlineUndoShown(plain, 0, true)).toBe(true);
		expect(inlineUndoLabel(plain.entry)).toBe("Removed from shelf");
	});

	it("shows only actions with their own confirmation elsewhere", () => {
		expect(inlineUndoShown(plain, 0, false)).toBe(false);
		expect(inlineUndoShown(confirmed, 0, false)).toBe(true);
		expect(inlineUndoLabel(confirmed.entry)).toBe(
			"Excluded from “t1”. Your Hardcover list is unchanged.",
		);
	});

	it("stays hidden once dismissed", () => {
		expect(inlineUndoShown(confirmed, 1500, false)).toBe(false);
		expect(inlineUndoShown(null, 0, true)).toBe(false);
	});
});
