import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryAuthor, LibrarySeries, LibraryTag } from "@/bindings";

const store = vi.hoisted(() => ({
	state: {
		series: [] as LibrarySeries[],
		seriesLoading: true,
		tags: null as LibraryTag[] | null,
		tagsLoading: true,
		authors: [] as LibraryAuthor[],
		authorsLoading: true,
		actions: {
			updateAuthor: vi.fn(async (_id: string, _updates: unknown) => {}),
			deleteAuthor: vi.fn(async (_id: string) => {}),
		},
	},
}));

vi.mock("@/stores/library/store", () => ({
	useLibraryStore: {
		getState: () => store.state,
		setState: (patch: Record<string, unknown>) =>
			Object.assign(store.state, patch),
	},
}));

import { placePathname, type Subject } from "@/lib/book-page";
import { getListScenario, listScenarios } from "./list-scenarios";

describe("list rows' links", () => {
	it("lead to each row's book page, which the runner finds as route/id", () => {
		for (const scenario of Object.values(listScenarios)) {
			const item = scenario.createItem(41, false);
			const subject = { kind: scenario.subject, id: item.id } as Subject;
			expect(placePathname(subject)).toBe(`${scenario.route}/${item.id}`);
		}
	});

	it("gives authors string ids and the others numbers, as their pages take", () => {
		expect(listScenarios.authors.createItem(0, false).id).toBe("1");
		expect(listScenarios.series.createItem(0, false).id).toBe(1);
		expect(listScenarios.tags.createItem(0, false).id).toBe(1);
		expect(listScenarios.publishers.createItem(0, false).id).toBe(1);
	});
});

describe("list fixture lifecycle", () => {
	beforeEach(() => {
		store.state.series = [{ id: 7, name: "Original series", book_count: 2 }];
		store.state.seriesLoading = true;
		store.state.tags = null;
		store.state.tagsLoading = true;
		store.state.authors = [
			{
				id: "8",
				name: "Original author",
				sortable_name: "Original author",
				book_count: 3,
			},
		];
		store.state.authorsLoading = true;
		vi.clearAllMocks();
	});

	it("restores the exact Series data and loading state without changing Authors", () => {
		const original = { ...store.state };
		const restore = getListScenario("series").install(100_000, false);
		expect(store.state.series).toHaveLength(100_000);
		expect(store.state.seriesLoading).toBe(false);
		expect(store.state.authors).toBe(original.authors);
		restore();
		expect(store.state.series).toBe(original.series);
		expect(store.state.seriesLoading).toBe(original.seriesLoading);
	});

	it("restores the exact Tags data and loading state without changing Series", () => {
		const original = { ...store.state };
		const restore = getListScenario("tags").install(500, false);
		expect(store.state.tags).toHaveLength(500);
		expect(store.state.tagsLoading).toBe(false);
		expect(store.state.series).toBe(original.series);
		restore();
		expect(store.state.tags).toBe(original.tags);
		expect(store.state.tagsLoading).toBe(original.tagsLoading);
	});

	it("blocks Author writes while fixtures are installed and restores the original actions", async () => {
		const original = { ...store.state };
		const restore = getListScenario("authors").install(12, false);
		try {
			await expect(store.state.actions.updateAuthor("1", {})).rejects.toThrow(
				"Fixture editing is disabled",
			);
			await expect(store.state.actions.deleteAuthor("1")).rejects.toThrow(
				"Fixture editing is disabled",
			);
			expect(original.actions.updateAuthor).not.toHaveBeenCalled();
			expect(original.actions.deleteAuthor).not.toHaveBeenCalled();
		} finally {
			restore();
		}
		expect(store.state.authors).toBe(original.authors);
		expect(store.state.authorsLoading).toBe(original.authorsLoading);
		expect(store.state.actions).toBe(original.actions);
	});
});
