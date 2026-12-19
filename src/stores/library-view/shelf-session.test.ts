import { describe, expect, it } from "vitest";
import type { ShelfSourceDraft } from "@/lib/shelf-sources";
import {
	initEditingShelfSources,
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
});
