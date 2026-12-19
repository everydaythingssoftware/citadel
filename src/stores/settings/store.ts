import { create } from "zustand";
import type {
	LibraryIdChange,
	MetadataProvider,
	SkippedLegacyShelf,
} from "@/bindings";
import type { Option } from "@/lib/option";
import { none, some } from "@/lib/option";
import { isDesktop } from "@/lib/platform/runtime";
import { accountService } from "@/lib/services/account";
import {
	CURRENT_SCHEMA_VERSION,
	migrateSettings,
} from "@/lib/platform/settings/migrate";
import {
	defaultSettings,
	type LibraryPath,
	type ProviderConfig,
	type SettingsKey,
	type SettingsManager,
	type SettingsSchema,
	type SettingsValue,
	type SharingSettings,
} from "@/lib/platform/settings/types";
import { libraryCatalog } from "@/lib/services/library-catalog";
import { legacyShelvesFromSmart, shelves } from "@/lib/services/shelves";

interface SettingsStore extends SettingsSchema {
	hydrated: boolean;
	settingsManager: SettingsManager | null;
	/** Legacy settings.json libraries that no longer exist; shown once. */
	droppedLibraries: LibraryPath[];
	/** Legacy shelves skipped because their library is not registered; shown once. */
	skippedShelves: SkippedLegacyShelf[];
	/** The legacy shelves import failed; settings keep the shelves to retry. */
	shelfImportError: string | null;
	/** Desktop: whether the local user's vault holds a key per provider. */
	providerKeys: Partial<Record<MetadataProvider, boolean>>;

	// Lifecycle
	init: (settingsManager: SettingsManager) => Promise<void>;

	// Domain-specific actions
	setTheme: (theme: "dark" | "light" | "auto") => Promise<void>;
	setStartFullscreen: (enabled: boolean) => Promise<void>;
	setAutoUpdateCheckingEnabled: (enabled: boolean) => Promise<void>;
	setHasCompletedFirstLaunch: (enabled: boolean) => Promise<void>;
	setActiveLibrary: (libraryId: string) => Promise<void>;
	setSharing: (sharing: SharingSettings) => Promise<void>;
	createLibrary: (absolutePath: string) => Promise<string>;
	renameLibrary: (id: string, displayName: string) => Promise<void>;
	/** Forgets a library; clears the active library if it was this one. */
	removeLibrary: (id: string) => Promise<void>;
	getActiveLibrary: () => Option<LibraryPath>;
	setProviderConfig: (
		id: MetadataProvider,
		patch: Partial<ProviderConfig>,
	) => Promise<void>;
	setProviderEnabled: (id: MetadataProvider, enabled: boolean) => Promise<void>;
	setAutoLookupOnImport: (enabled: boolean) => Promise<void>;
	setHiddenUpdateVersion: (version: string) => Promise<void>;
	setProviderKeyPresent: (id: MetadataProvider, present: boolean) => void;
	refreshProviderKeys: () => Promise<void>;
}

const upsertLibrary = (libraries: LibraryPath[], library: LibraryPath) =>
	libraries.some(({ id }) => id === library.id)
		? libraries.map((existing) =>
				existing.id === library.id ? library : existing,
			)
		: [...libraries, library];

/**
 * The library list lives in citadel.db (ADR 0009). A list still in
 * settings.json is imported once, keyed by Calibre UUID; entries whose folder
 * is gone are dropped and reported.
 */
const loadLibraries = async (
	settingsManager: SettingsManager,
	settings: SettingsSchema,
): Promise<
	Pick<
		SettingsStore,
		"libraryPaths" | "activeLibraryId" | "droppedLibraries"
	> & {
		libraryIdChanges: LibraryIdChange[];
	}
> => {
	if (settings.libraryPaths.length === 0)
		return {
			libraryPaths: await libraryCatalog.list(),
			activeLibraryId: settings.activeLibraryId,
			droppedLibraries: [],
			libraryIdChanges: [],
		};
	const result = await libraryCatalog.importLegacy(settings.libraryPaths);
	const activeLibraryId =
		result.idChanges.find(
			({ previousId }) => previousId === settings.activeLibraryId,
		)?.id ?? "";
	await settingsManager.set("activeLibraryId", activeLibraryId);
	await settingsManager.set("libraryPaths", []);
	return {
		libraryPaths: result.libraries,
		activeLibraryId,
		droppedLibraries: result.dropped,
		libraryIdChanges: result.idChanges,
	};
};

const setSetting = <K extends SettingsKey>(
	target: SettingsSchema,
	key: K,
	value: SettingsValue<K>,
) => {
	target[key] = value;
};

// Helper to update store and persist to disk
const persistSetting = async <K extends SettingsKey>(
	set: (partial: Partial<SettingsStore>) => void,
	get: () => SettingsStore,
	key: K,
	value: SettingsValue<K>,
) => {
	const { settingsManager } = get();
	if (!settingsManager) {
		throw new Error("Settings manager not initialized");
	}

	// Update store immediately for responsive UI
	set({ [key]: value } as Partial<SettingsStore>);

	// Persist to disk
	await settingsManager.set(key, value);
};

export const useSettings = create<SettingsStore>((set, get) => ({
	...defaultSettings,
	hydrated: false,
	settingsManager: null,
	droppedLibraries: [],
	skippedShelves: [],
	shelfImportError: null,
	providerKeys: {},

	init: async (settingsManager: SettingsManager) => {
		set({ settingsManager });
		try {
			await settingsManager.initialize();

			// Load all settings from manager
			const initialSettings = {} as SettingsSchema;
			for (const key of Object.keys(defaultSettings) as SettingsKey[]) {
				const value = await settingsManager.get(key);
				setSetting(initialSettings, key, value);
			}

			// One-time schema migration (e.g. flat Hardcover keys -> provider
			// block). Persist only when the version actually advanced.
			let migrated = migrateSettings(initialSettings);
			let providerSettingsChanged =
				migrated.settingsSchemaVersion !==
				initialSettings.settingsSchemaVersion;
			const legacyHardcoverKey =
				migrated.metadataProviders.configs.hardcover?.apiKey.trim() ?? "";
			const providerKeys: Partial<Record<MetadataProvider, boolean>> = {};
			if (isDesktop) {
				if (legacyHardcoverKey.length > 0) {
					try {
						await accountService.importLegacyProviderKey?.(
							"hardcover",
							legacyHardcoverKey,
						);
						const hardcover = migrated.metadataProviders.configs.hardcover;
						if (hardcover !== undefined) {
							migrated = {
								...migrated,
								metadataProviders: {
									...migrated.metadataProviders,
									configs: {
										...migrated.metadataProviders.configs,
										hardcover: { ...hardcover, apiKey: "" },
									},
								},
							};
						}
						providerSettingsChanged = true;
					} catch (error) {
						console.error(
							"Failed to move the Hardcover key to the vault:",
							error,
						);
					}
				}
				try {
					const credentials = await accountService.listProviderCredentials();
					for (const credential of credentials) {
						providerKeys[credential.provider] = true;
					}
				} catch (error) {
					console.error("Failed to read saved provider keys:", error);
				}
			}
			const libraries = await loadLibraries(settingsManager, migrated).catch(
				(error: unknown) => {
					console.error("Failed to load libraries:", error);
					return {
						libraryPaths: [],
						activeLibraryId: migrated.activeLibraryId,
						droppedLibraries: [],
						libraryIdChanges: [] as LibraryIdChange[],
					};
				},
			);
			if (providerSettingsChanged) {
				await settingsManager.set(
					"metadataProviders",
					migrated.metadataProviders,
				);
			}
			if (
				migrated.settingsSchemaVersion !== initialSettings.settingsSchemaVersion
			) {
				await settingsManager.set(
					"settingsSchemaVersion",
					migrated.settingsSchemaVersion,
				);
			}

			// v5 -> v6: shelves moved into citadel.db. Import them once after
			// libraries, keep them in settings.json until the import succeeds,
			// and only then clear the key and advance the schema marker.
			let smartShelves = migrated.smartShelves;
			let settingsSchemaVersion = migrated.settingsSchemaVersion;
			let skippedShelves: SkippedLegacyShelf[] = [];
			let shelfImportError: string | null = null;
			if (smartShelves.length > 0) {
				try {
					const report = await shelves.importLegacy(
						legacyShelvesFromSmart(smartShelves, libraries.libraryIdChanges),
					);
					const deferred = report.skipped.some(
						(entry) => entry.libraryId === null,
					);
					if (!deferred) {
						await settingsManager.set("smartShelves", []);
						await settingsManager.set(
							"settingsSchemaVersion",
							CURRENT_SCHEMA_VERSION,
						);
						smartShelves = [];
						settingsSchemaVersion = CURRENT_SCHEMA_VERSION;
						skippedShelves = report.skipped;
					}
				} catch (error) {
					console.error("Failed to import shelves:", error);
					shelfImportError =
						error instanceof Error ? error.message : String(error);
				}
			} else if (settingsSchemaVersion < CURRENT_SCHEMA_VERSION) {
				await settingsManager.set("smartShelves", []);
				await settingsManager.set(
					"settingsSchemaVersion",
					CURRENT_SCHEMA_VERSION,
				);
				settingsSchemaVersion = CURRENT_SCHEMA_VERSION;
			}
			set({
				...migrated,
				...libraries,
				smartShelves,
				settingsSchemaVersion,
				skippedShelves,
				shelfImportError,
				providerKeys,
				hydrated: true,
			});

			// Mirror changes persisted by other windows (e.g. the Settings
			// window changing theme or the active library) into this window's
			// store. Receiving never re-persists, so there is no echo loop.
			void settingsManager.onChange?.((key, value) => {
				// The library list is citadel.db's; settings.json only ever
				// holds the emptied legacy key. Shelves are no longer settings.
				if (
					key === "libraryPaths" ||
					key === "smartShelves" ||
					Object.is(get()[key], value)
				)
					return;
				set({ [key]: value } as Partial<SettingsStore>);
				if (key === "metadataProviders" && isDesktop)
					void get().refreshProviderKeys();
			});
			void libraryCatalog.onChange((libraryPaths) => set({ libraryPaths }));
		} catch (e) {
			console.error("Failed to initialize settings:", e);
		}
	},

	setTheme: async (theme) => {
		await persistSetting(set, get, "theme", theme);
	},

	setStartFullscreen: async (enabled) => {
		await persistSetting(set, get, "startFullscreen", enabled);
	},

	setAutoUpdateCheckingEnabled: async (enabled) => {
		await persistSetting(set, get, "autoUpdateCheckingEnabled", enabled);
	},

	setHasCompletedFirstLaunch: async (enabled) => {
		await persistSetting(set, get, "hasCompletedFirstLaunch", enabled);
	},

	setActiveLibrary: async (libraryId) => {
		await persistSetting(set, get, "activeLibraryId", libraryId);
	},

	createLibrary: async (absolutePath) => {
		const library = await libraryCatalog.register(absolutePath);
		set({ libraryPaths: upsertLibrary(get().libraryPaths, library) });
		return library.id;
	},

	renameLibrary: async (id, displayName) => {
		const target = get().libraryPaths.find((library) => library.id === id);
		if (!target) {
			throw new Error(`No library with id ${id}`);
		}

		const trimmed = displayName.trim();
		if (trimmed.length === 0) {
			throw new Error("Library name cannot be empty");
		}
		if (trimmed === target.displayName) return;

		const library = await libraryCatalog.rename(id, trimmed);
		set({ libraryPaths: upsertLibrary(get().libraryPaths, library) });
	},

	removeLibrary: async (id) => {
		await libraryCatalog.remove(id);
		set({
			libraryPaths: get().libraryPaths.filter((library) => library.id !== id),
		});
		if (get().activeLibraryId === id) {
			await persistSetting(set, get, "activeLibraryId", "");
		}
	},

	getActiveLibrary: () => {
		const { activeLibraryId, libraryPaths } = get();
		const activeLibrary = libraryPaths.find(
			(library) => library.id === activeLibraryId,
		);

		if (activeLibrary === undefined) return none();

		return some(activeLibrary);
	},

	setProviderConfig: async (id, patch) => {
		const current = get().metadataProviders;
		const existing = current.configs[id] ?? { enabled: false, apiKey: "" };
		await persistSetting(set, get, "metadataProviders", {
			...current,
			configs: { ...current.configs, [id]: { ...existing, ...patch } },
		});
	},

	setProviderEnabled: async (id, enabled) => {
		await get().setProviderConfig(id, { enabled });
	},

	setAutoLookupOnImport: async (enabled) => {
		const current = get().metadataProviders;
		await persistSetting(set, get, "metadataProviders", {
			...current,
			autoLookupOnImport: enabled,
		});
	},

	setHiddenUpdateVersion: async (version) => {
		await persistSetting(set, get, "hiddenUpdateVersion", version);
	},

	setSharing: async (sharing) => {
		await persistSetting(set, get, "sharing", sharing);
	},

	setProviderKeyPresent: (id, present) => {
		set((state) => ({
			providerKeys: { ...state.providerKeys, [id]: present },
		}));
	},

	refreshProviderKeys: async () => {
		if (!isDesktop) return;
		try {
			const credentials = await accountService.listProviderCredentials();
			const providerKeys: Partial<Record<MetadataProvider, boolean>> = {};
			for (const credential of credentials) {
				providerKeys[credential.provider] = true;
			}
			set({ providerKeys });
		} catch (error) {
			console.error("Failed to read saved provider keys:", error);
		}
	},
}));

// Custom hook - derives Option from primitives to avoid reference equality issues
export const useActiveLibraryPath = (): Option<string> => {
	const activeLibraryId = useSettings((state) => state.activeLibraryId);
	const libraryPaths = useSettings((state) => state.libraryPaths);

	// Derive Option inline - React only re-renders if dependencies change
	if (!activeLibraryId || activeLibraryId.length === 0) {
		return none();
	}

	const activeLibrary = libraryPaths.find(
		(library) => library.id === activeLibraryId,
	);

	if (activeLibrary?.absolutePath) {
		return some(activeLibrary.absolutePath);
	}

	return none();
};
