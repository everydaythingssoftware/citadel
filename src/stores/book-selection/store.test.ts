import { beforeEach, describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import {
	emptySelection,
	type GridPlace,
	selectOnly,
} from "@/lib/book-selection";
import {
	forgetDeletedBooks,
	parkSelection,
	takeParkedSelection,
	useBookSelectionStore,
} from "./store";

const book = (id: string): LibraryBook => ({ id }) as LibraryBook;

const place = (entryKey: string, viewKey = "view"): GridPlace => ({
	libraryPath: "/library",
	entryKey,
	viewKey,
});

const leftOn = (entryKey: string, id: string, viewKey = "view") => ({
	...place(entryKey, viewKey),
	selection: selectOnly(0, book(id).id),
	detailsBook: book(id),
	detailsOpen: true,
});

beforeEach(() => {
	useBookSelectionStore.setState({
		selection: emptySelection,
		detailsBook: null,
		detailsOpen: false,
		parked: new Map(),
	});
});

describe("parked selections", () => {
	it("come back to the page they were left on, once", () => {
		parkSelection(leftOn("entry-a", "x"));
		const taken = takeParkedSelection(place("entry-a"));
		expect(taken?.selection.ids.has("x")).toBe(true);
		expect(taken?.detailsOpen).toBe(true);
		expect(takeParkedSelection(place("entry-a"))).toBeUndefined();
	});

	it("are refused for another view or library, and not kept", () => {
		parkSelection(leftOn("entry-a", "x"));
		expect(takeParkedSelection(place("entry-a", "other"))).toBeUndefined();
		expect(takeParkedSelection(place("entry-a"))).toBeUndefined();
	});

	it("are not parked when nothing was selected or open", () => {
		parkSelection({
			...place("entry-a"),
			selection: emptySelection,
			detailsBook: null,
			detailsOpen: false,
		});
		expect(useBookSelectionStore.getState().parked.size).toBe(0);
	});

	it("keep only the most recently left pages", () => {
		for (let index = 0; index < 10; index++)
			parkSelection(leftOn(`entry-${index}`, `book-${index}`));
		const parked = useBookSelectionStore.getState().parked;
		expect(parked.size).toBe(8);
		expect(parked.has("entry-0")).toBe(false);
		expect(parked.has("entry-9")).toBe(true);
	});

	it("lose a deleted book, live or parked", () => {
		parkSelection(leftOn("entry-a", "gone"));
		useBookSelectionStore.setState({
			...leftOn("entry-a", "live"),
			parked: useBookSelectionStore.getState().parked,
		});
		forgetDeletedBooks(["gone", "live"]);
		const state = useBookSelectionStore.getState();
		expect(state.selection.ids.has("live")).toBe(false);
		const parked = state.parked.get("entry-a");
		expect(parked?.selection.ids.has("gone")).toBe(false);
		expect(parked?.detailsOpen).toBe(false);
	});

	it("start empty on a fresh store", () => {
		expect(useBookSelectionStore.getState().parked.size).toBe(0);
	});
});
