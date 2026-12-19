import { describe, expect, it } from "vitest";
import {
	sourceActionLabel,
	sourcesChanged,
	type ShelfSourceDraft,
} from "@/lib/shelf-sources";
import {
	clearSourcePickerRequest,
	initEditingShelfSources,
	requestSourcePicker,
	revertEditingShelfSources,
	setEditingShelf,
	setEditingShelfSources,
	useShelfSession,
} from "./shelf-session";

const draft = (feedId: string): ShelfSourceDraft => ({
	source: "hardcover",
	feedId,
	feedName: feedId,
	feedWebUrl: null,
});

describe("Edit Shelf source draft", () => {
	it("keeps a baseline for Revert and clears it on save or leave", () => {
		setEditingShelf("s1", { included: [], excluded: [] });
		initEditingShelfSources("s1", [draft("status:1")]);
		setEditingShelfSources("s1", [draft("status:1"), draft("list:2")]);

		expect(
			useShelfSession.getState().editingSources?.map((source) => source.feedId),
		).toEqual(["status:1", "list:2"]);

		revertEditingShelfSources("s1");
		expect(
			useShelfSession.getState().editingSources?.map((source) => source.feedId),
		).toEqual(["status:1"]);

		setEditingShelf(null);
		expect(useShelfSession.getState().editingSources).toBeNull();
		expect(useShelfSession.getState().editingSourceBaseline).toBeNull();
	});

	it("does not seed a snapshot after the draft already changed", () => {
		setEditingShelf("s2", { included: [], excluded: [] });
		initEditingShelfSources("s2", []);
		setEditingShelfSources("s2", [draft("list:1")]);
		initEditingShelfSources("s2", [draft("status:1")]);
		expect(
			useShelfSession.getState().editingSources?.map((source) => source.feedId),
		).toEqual(["list:1"]);
	});

	it("reverts after removing, adding, and removing then re-adding the same feed", () => {
		const baseline = [draft("status:1"), draft("status:2")];
		setEditingShelf("s3", { included: [], excluded: [] });
		initEditingShelfSources("s3", baseline);
		const state = () => useShelfSession.getState();
		const ids = () => state().editingSources?.map((source) => source.feedId);

		setEditingShelfSources("s3", [draft("status:2")]);
		expect(ids()).toEqual(["status:2"]);
		expect(
			sourcesChanged(
				state().editingSourceBaseline ?? [],
				state().editingSources ?? [],
			),
		).toBe(true);
		revertEditingShelfSources("s3");
		expect(ids()).toEqual(["status:1", "status:2"]);

		setEditingShelfSources("s3", [...baseline, draft("list:7")]);
		expect(ids()).toEqual(["status:1", "status:2", "list:7"]);
		revertEditingShelfSources("s3");
		expect(ids()).toEqual(["status:1", "status:2"]);

		setEditingShelfSources("s3", [draft("status:2"), draft("status:1")]);
		// A saved feed taken off and put back returns to its place.
		expect(ids()).toEqual(["status:1", "status:2"]);
		expect(
			sourcesChanged(
				state().editingSourceBaseline ?? [],
				state().editingSources ?? [],
			),
		).toBe(false);
		revertEditingShelfSources("s3");
		expect(ids()).toEqual(["status:1", "status:2"]);
	});

	it("keeps saved sources in their saved order with new ones after", () => {
		setEditingShelf("s4", { included: [], excluded: [] });
		initEditingShelfSources("s4", [draft("status:1"), draft("status:2")]);
		const ids = () =>
			useShelfSession.getState().editingSources?.map((source) => source.feedId);
		setEditingShelfSources("s4", [draft("status:2")]);
		setEditingShelfSources("s4", [draft("status:2"), draft("list:7")]);
		setEditingShelfSources("s4", [
			draft("status:2"),
			draft("list:7"),
			draft("status:1"),
		]);
		expect(ids()).toEqual(["status:1", "status:2", "list:7"]);
	});
});

describe("an empty shelf's Add source…", () => {
	it("asks the next Filter menu to start in the source picker, once", () => {
		requestSourcePicker();
		expect(useShelfSession.getState().sourcePickerRequested).toBe(true);
		clearSourcePickerRequest();
		expect(useShelfSession.getState().sourcePickerRequested).toBe(false);
	});

	it("drops the request when Edit Shelf ends", () => {
		setEditingShelf("s1", { included: [], excluded: [] });
		requestSourcePicker();
		setEditingShelf(null);
		expect(useShelfSession.getState().sourcePickerRequested).toBe(false);
	});

	it("is named for what it does, with or without a key", () => {
		expect(sourceActionLabel(true)).toBe("Add source…");
		expect(sourceActionLabel(false)).toBe("Connect Hardcover…");
	});
});
