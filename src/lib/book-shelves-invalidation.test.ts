import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/shelves", () => ({ shelves: {} }));
vi.mock("@/lib/services/sources", () => ({ sources: {} }));

import { useLibraryStore } from "@/stores/library/store";
import { useShelves } from "@/stores/shelves/store";
import { useSources } from "@/stores/sources/store";
import { subscribeBookShelvesInvalidation } from "./book-shelves-invalidation";

const fakeDocument = Object.assign(new EventTarget(), {
	visibilityState: "visible" as DocumentVisibilityState,
});

describe("subscribeBookShelvesInvalidation", () => {
	let onChange: ReturnType<typeof vi.fn<() => void>>;
	let unsubscribe: () => void;

	beforeEach(() => {
		vi.stubGlobal("window", new EventTarget());
		vi.stubGlobal("document", fakeDocument);
		onChange = vi.fn<() => void>();
		unsubscribe = subscribeBookShelvesInvalidation(onChange);
	});

	afterEach(() => {
		unsubscribe();
		vi.unstubAllGlobals();
	});

	it("fires when a shelf or its Always include and Exclude books change", () => {
		useShelves.setState({ shelves: [] });
		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it("fires when a shelf's sources change", () => {
		useSources.setState({ byShelf: { s1: [] } });
		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it("fires when the grid's book cache is invalidated", () => {
		useLibraryStore.getState().actions.invalidateBooks();
		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it("ignores unrelated store changes", () => {
		useShelves.setState({ loading: true });
		useSources.setState({ fetching: { x: true } });
		expect(onChange).not.toHaveBeenCalled();
	});

	it("fires on window focus and when the page becomes visible", () => {
		window.dispatchEvent(new Event("focus"));
		document.dispatchEvent(new Event("visibilitychange"));
		expect(onChange).toHaveBeenCalledTimes(2);
	});

	it("stops after unsubscribing", () => {
		unsubscribe();
		useShelves.setState({ shelves: [] });
		window.dispatchEvent(new Event("focus"));
		expect(onChange).not.toHaveBeenCalled();
	});
});
