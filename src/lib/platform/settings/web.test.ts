import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "./types";
import { createWebSettingsManager } from "./web";

const createFakeLocalStorage = () => {
	const backing = new Map<string, string>();
	return {
		getItem: (key: string) => backing.get(key) ?? null,
		setItem: (key: string, value: string) => {
			backing.set(key, value);
		},
		removeItem: (key: string) => {
			backing.delete(key);
		},
		clear: () => {
			backing.clear();
		},
	};
};

afterEach(() => vi.unstubAllGlobals());

describe("web settings manager shelves cleanup", () => {
	it("ignores and clears legacy browser shelves", async () => {
		const storage = createFakeLocalStorage();
		storage.setItem(
			"smartShelves",
			JSON.stringify([
				{
					id: "builtin-unread",
					name: "Unread",
					filter: { query: "", sortOrder: "authorAz", hideRead: true },
				},
			]),
		);
		vi.stubGlobal("localStorage", storage);
		const manager = createWebSettingsManager(defaultSettings);

		const initial = await manager.initialize();
		expect(initial.smartShelves).toEqual([]);
		expect(storage.getItem("smartShelves")).toBeNull();
		expect(await manager.get("smartShelves")).toEqual([]);

		await manager.set("smartShelves", [
			{
				id: "s1",
				name: "Reading",
				filter: { query: "", sortOrder: "authorAz", hideRead: false },
			},
		]);
		expect(storage.getItem("smartShelves")).toBeNull();
		expect(await manager.get("smartShelves")).toEqual([]);
	});
});
