import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryEntry } from "@/bindings";
import {
	defaultSettings,
	type SettingsKey,
	type SettingsManager,
	type SettingsSchema,
	type SettingsValue,
} from "@/lib/platform/settings/types";

// An in-memory stand-in for the citadel.db registry behind LibraryCatalog.
// Paths under /missing are treated as folders that no longer hold a library.
const registry = vi.hoisted(() => ({
	libraries: [] as LibraryEntry[],
}));
const shelfImport = vi.hoisted(() => ({
	importLegacy: vi.fn(),
}));
const idFor = (path: string) => `calibre-${path}`;
vi.mock("@/lib/services/shelves", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("@/lib/services/shelves")>();
	return {
		...actual,
		shelves: { ...actual.shelves, importLegacy: shelfImport.importLegacy },
	};
});
vi.mock("@/lib/services/library-catalog", () => ({
	libraryCatalog: {
		list: async () => [...registry.libraries],
		register: async (path: string) => {
			const existing = registry.libraries.find(({ id }) => id === idFor(path));
			if (existing) return existing;
			const library = {
				id: idFor(path),
				displayName: path.split("/").at(-1) ?? "",
				absolutePath: path,
			};
			registry.libraries.push(library);
			return library;
		},
		remove: async (id: string) => {
			registry.libraries = registry.libraries.filter(
				(entry) => entry.id !== id,
			);
		},
		rename: async (id: string, displayName: string) => {
			const library = registry.libraries.find((entry) => entry.id === id);
			if (!library) throw new Error(`No library has ID '${id}'.`);
			library.displayName = displayName;
			return { ...library };
		},
		importLegacy: async (entries: LibraryEntry[]) => {
			const kept = entries.filter(
				({ absolutePath }) => !absolutePath.startsWith("/missing"),
			);
			for (const entry of kept)
				registry.libraries.push({ ...entry, id: idFor(entry.absolutePath) });
			return {
				libraries: [...registry.libraries],
				idChanges: kept.map((entry) => ({
					previousId: entry.id,
					id: idFor(entry.absolutePath),
				})),
				dropped: entries.filter(({ absolutePath }) =>
					absolutePath.startsWith("/missing"),
				),
			};
		},
		onChange: async () => () => {},
	},
}));

beforeEach(() => {
	registry.libraries = [];
	shelfImport.importLegacy.mockReset();
	shelfImport.importLegacy.mockResolvedValue({ imported: [], skipped: [] });
});

const setSetting = <K extends SettingsKey>(
	target: SettingsSchema,
	key: K,
	value: SettingsValue<K>,
) => {
	target[key] = value;
};

// Mirrors createWebSettingsManager (web.ts), but backed by a Map so the
// fake "disk" outlives store re-imports — letting tests simulate an app
// restart by re-initializing a fresh store with the same manager.
const createFakeSettingsManager = (): SettingsManager => {
	const backing = new Map<string, string>();
	return {
		initialize: () => {
			// Seed default values for missing keys
			for (const [key, value] of Object.entries(defaultSettings)) {
				if (!backing.has(key)) {
					backing.set(key, JSON.stringify(value));
				}
			}

			// Return fresh values from the backing map
			const initialSettings = {} as SettingsSchema;
			for (const key of Object.keys(defaultSettings) as SettingsKey[]) {
				const item = backing.get(key);

				const parsed = item
					? (JSON.parse(item) as SettingsValue<typeof key>)
					: defaultSettings[key];

				setSetting(initialSettings, key, parsed);
			}

			return Promise.resolve(initialSettings);
		},

		set: <K extends SettingsKey>(key: K, value: SettingsValue<K>) => {
			backing.set(key, JSON.stringify(value));

			return Promise.resolve();
		},

		get: <K extends SettingsKey>(key: K) => {
			const item = backing.get(key);

			if (!item) {
				throw new Error(`Settings store missing key ${key}`);
			}

			const parsed = JSON.parse(item) as SettingsValue<K>;

			return Promise.resolve(parsed);
		},
	};
};

// Each test re-imports a fresh module instance so zustand state from one
// test (or one simulated "app run") cannot leak into the next.
const importStore = async (manager: SettingsManager) => {
	vi.resetModules();
	const { useSettings } = await import("./store");
	await useSettings.getState().init(manager);
	return useSettings;
};

const legacyShelf = (
	overrides: Partial<SettingsSchema["smartShelves"][number]> = {},
): SettingsSchema["smartShelves"][number] => ({
	id: "shelf-1",
	name: "Reading",
	filter: {
		query: "dune",
		sortOrder: "nameAz",
		hideRead: false,
		tagIds: [7],
		...overrides.filter,
	},
	...overrides,
});

const seedLegacyShelves = async (
	manager: SettingsManager,
	shelves: SettingsSchema["smartShelves"],
	version = 5,
) => {
	await manager.initialize();
	await manager.set("smartShelves", shelves);
	await manager.set("settingsSchemaVersion", version);
};

describe("useSettings shelf import", () => {
	it("init has no built-in shelf in settings and marks schema v6", async () => {
		const manager = createFakeSettingsManager();
		const useSettings = await importStore(manager);

		const state = useSettings.getState();
		expect(state.hydrated).toBe(true);
		expect(state.smartShelves).toEqual([]);
		expect(state.settingsSchemaVersion).toBe(6);
		expect(await manager.get("smartShelves")).toEqual([]);
		expect(await manager.get("settingsSchemaVersion")).toBe(6);
		expect(shelfImport.importLegacy).not.toHaveBeenCalled();
	});

	it("imports legacy shelves with mapped library ids, then clears them and bumps to v6", async () => {
		const manager = createFakeSettingsManager();
		await manager.initialize();
		await manager.set("libraryPaths", [
			{ id: "old-1", displayName: "Fiction", absolutePath: "/books/fiction" },
		]);
		await manager.set("activeLibraryId", "old-1");
		await manager.set("smartShelves", [
			legacyShelf({
				id: "shelf-1",
				name: "Reading",
				filter: {
					query: "dune",
					sortOrder: "nameAz",
					hideRead: false,
					tagIds: [7],
					libraryId: "old-1",
				},
			}),
		]);
		await manager.set("settingsSchemaVersion", 5);
		shelfImport.importLegacy.mockResolvedValue({
			imported: [],
			skipped: [],
		});

		const useSettings = await importStore(manager);
		const state = useSettings.getState();

		expect(shelfImport.importLegacy).toHaveBeenCalledWith([
			expect.objectContaining({
				id: "shelf-1",
				name: "Reading",
				libraryId: idFor("/books/fiction"),
				query: "dune",
				sortOrder: "nameAz",
				hideRead: false,
				rules: {
					match: "All",
					items: [
						{
							kind: "Condition",
							field: "List",
							list: "Tags",
							operator: "AllOf",
							values: [7],
							none: false,
						},
					],
				},
			}),
		]);
		expect(state.smartShelves).toEqual([]);
		expect(state.settingsSchemaVersion).toBe(6);
		expect(await manager.get("smartShelves")).toEqual([]);
		expect(await manager.get("settingsSchemaVersion")).toBe(6);
	});

	it("keeps legacy shelves and surfaces the error when the import fails", async () => {
		const manager = createFakeSettingsManager();
		const shelves = [legacyShelf()];
		await seedLegacyShelves(manager, shelves);
		shelfImport.importLegacy.mockRejectedValue(new Error("disk full"));

		const useSettings = await importStore(manager);
		const state = useSettings.getState();

		expect(state.smartShelves).toEqual(shelves);
		expect(state.shelfImportError).toBe("disk full");
		expect(state.settingsSchemaVersion).toBe(5);
		expect(await manager.get("smartShelves")).toEqual(shelves);
		expect(await manager.get("settingsSchemaVersion")).toBe(5);
	});

	it("retries after a failure, succeeds, and does not import again on restart", async () => {
		const manager = createFakeSettingsManager();
		const shelves = [legacyShelf()];
		await seedLegacyShelves(manager, shelves);
		shelfImport.importLegacy.mockRejectedValueOnce(new Error("offline"));
		await importStore(manager);
		expect(await manager.get("smartShelves")).toEqual(shelves);

		const second = await importStore(manager);
		expect(shelfImport.importLegacy).toHaveBeenCalledTimes(2);
		expect(second.getState().smartShelves).toEqual([]);
		expect(await manager.get("smartShelves")).toEqual([]);
		expect(await manager.get("settingsSchemaVersion")).toBe(6);

		await importStore(manager);
		expect(shelfImport.importLegacy).toHaveBeenCalledTimes(2);
	});

	it("reports a shelf for an unregistered library as skipped and clears settings", async () => {
		const manager = createFakeSettingsManager();
		const shelves = [
			legacyShelf({
				id: "shelf-gone",
				name: "Old library shelf",
				filter: {
					query: "",
					sortOrder: "authorAz",
					hideRead: false,
					libraryId: "missing-library",
				},
			}),
		];
		await seedLegacyShelves(manager, shelves);
		shelfImport.importLegacy.mockResolvedValue({
			imported: [],
			skipped: [
				{
					id: "shelf-gone",
					name: "Old library shelf",
					libraryId: "missing-library",
				},
			],
		});

		const useSettings = await importStore(manager);
		const state = useSettings.getState();

		expect(state.skippedShelves).toEqual([
			{
				id: "shelf-gone",
				name: "Old library shelf",
				libraryId: "missing-library",
			},
		]);
		expect(state.smartShelves).toEqual([]);
		expect(await manager.get("smartShelves")).toEqual([]);
		expect(await manager.get("settingsSchemaVersion")).toBe(6);
	});

	it("keeps global shelves in settings when no library is registered yet", async () => {
		const manager = createFakeSettingsManager();
		const shelves = [
			legacyShelf({
				filter: { query: "", sortOrder: "authorAz", hideRead: false },
			}),
		];
		await seedLegacyShelves(manager, shelves);
		shelfImport.importLegacy.mockResolvedValue({
			imported: [],
			skipped: [{ id: "shelf-1", name: "Reading", libraryId: null }],
		});

		const useSettings = await importStore(manager);

		expect(useSettings.getState().smartShelves).toEqual(shelves);
		expect(await manager.get("smartShelves")).toEqual(shelves);
		expect(await manager.get("settingsSchemaVersion")).toBe(5);
	});
});

describe("useSettings library registry", () => {
	const CALIBRE_PATH = "/Users/reader/Books/Calibre Library";

	it("createLibrary registers the folder and returns its Calibre ID", async () => {
		const useSettings = await importStore(createFakeSettingsManager());
		const id = await useSettings.getState().createLibrary(CALIBRE_PATH);

		expect(id).toBe(idFor(CALIBRE_PATH));
		expect(await useSettings.getState().createLibrary(CALIBRE_PATH)).toBe(id);
		expect(useSettings.getState().libraryPaths).toEqual([
			{ id, displayName: "Calibre Library", absolutePath: CALIBRE_PATH },
		]);
	});

	it("removeLibrary forgets the library and clears it if it was active", async () => {
		const manager = createFakeSettingsManager();
		const useSettings = await importStore(manager);
		const id = await useSettings.getState().createLibrary(CALIBRE_PATH);
		const other = await useSettings.getState().createLibrary("/Books/Other");
		await useSettings.getState().setActiveLibrary(id);

		await useSettings.getState().removeLibrary(other);
		expect(useSettings.getState().activeLibraryId).toBe(id);

		await useSettings.getState().removeLibrary(id);
		expect(useSettings.getState().libraryPaths).toEqual([]);
		expect(registry.libraries).toEqual([]);
		expect(useSettings.getState().activeLibraryId).toBe("");
		expect(await manager.get("activeLibraryId")).toBe("");
	});

	it("renameLibrary trims the name and stores it in the registry", async () => {
		const manager = createFakeSettingsManager();
		const useSettings = await importStore(manager);
		const id = await useSettings.getState().createLibrary(CALIBRE_PATH);

		await useSettings.getState().renameLibrary(id, "  Main Shelf  ");

		const renamed = useSettings
			.getState()
			.libraryPaths.find((library) => library.id === id);
		expect(renamed?.displayName).toBe("Main Shelf");
		expect(registry.libraries[0]?.displayName).toBe("Main Shelf");
		expect(await manager.get("libraryPaths")).toEqual([]);
	});

	it("renameLibrary is a no-op when the trimmed name is unchanged", async () => {
		const useSettings = await importStore(createFakeSettingsManager());
		const id = await useSettings.getState().createLibrary(CALIBRE_PATH);
		const before = useSettings.getState().libraryPaths;

		await useSettings.getState().renameLibrary(id, "  Calibre Library  ");

		expect(useSettings.getState().libraryPaths).toBe(before);
	});

	it("renameLibrary rejects empty and whitespace-only names without changing state", async () => {
		const useSettings = await importStore(createFakeSettingsManager());
		const id = await useSettings.getState().createLibrary(CALIBRE_PATH);

		await expect(useSettings.getState().renameLibrary(id, "")).rejects.toThrow(
			"Library name cannot be empty",
		);
		await expect(
			useSettings.getState().renameLibrary(id, "   "),
		).rejects.toThrow("Library name cannot be empty");
		expect(registry.libraries[0]?.displayName).toBe("Calibre Library");
	});

	it("renameLibrary throws for an unknown id", async () => {
		const useSettings = await importStore(createFakeSettingsManager());

		await expect(
			useSettings.getState().renameLibrary("no-such-library", "Anything"),
		).rejects.toThrow("No library with id no-such-library");
	});

	it("a renamed library survives an app restart", async () => {
		const manager = createFakeSettingsManager();
		const first = await importStore(manager);
		const id = await first.getState().createLibrary(CALIBRE_PATH);
		await first.getState().renameLibrary(id, "Main Shelf");

		const second = await importStore(manager);

		expect(
			second.getState().libraryPaths.find((library) => library.id === id)
				?.displayName,
		).toBe("Main Shelf");
	});

	it("imports a legacy settings.json list once, remapping the active library and reporting missing folders", async () => {
		const manager = createFakeSettingsManager();
		await manager.initialize();
		await manager.set("libraryPaths", [
			{ id: "old-1", displayName: "Fiction", absolutePath: "/books/fiction" },
			{ id: "old-2", displayName: "Gone", absolutePath: "/missing/gone" },
		]);
		await manager.set("activeLibraryId", "old-1");

		const useSettings = await importStore(manager);
		const state = useSettings.getState();

		expect(state.libraryPaths).toEqual([
			{
				id: idFor("/books/fiction"),
				displayName: "Fiction",
				absolutePath: "/books/fiction",
			},
		]);
		expect(state.activeLibraryId).toBe(idFor("/books/fiction"));
		expect(
			state.droppedLibraries.map(({ displayName }) => displayName),
		).toEqual(["Gone"]);
		expect(await manager.get("libraryPaths")).toEqual([]);
		expect(await manager.get("activeLibraryId")).toBe(idFor("/books/fiction"));

		const restarted = await importStore(manager);
		expect(restarted.getState().droppedLibraries).toEqual([]);
		expect(restarted.getState().libraryPaths).toHaveLength(1);
	});

	it("clears the active library when the legacy active entry was dropped", async () => {
		const manager = createFakeSettingsManager();
		await manager.initialize();
		await manager.set("libraryPaths", [
			{ id: "old-2", displayName: "Gone", absolutePath: "/missing/gone" },
		]);
		await manager.set("activeLibraryId", "old-2");

		const useSettings = await importStore(manager);

		expect(useSettings.getState().activeLibraryId).toBe("");
		expect(useSettings.getState().libraryPaths).toEqual([]);
	});
});
