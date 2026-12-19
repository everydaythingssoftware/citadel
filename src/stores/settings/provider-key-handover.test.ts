import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	defaultSettings,
	type SettingsKey,
	type SettingsManager,
	type SettingsSchema,
	type SettingsValue,
} from "@/lib/platform/settings/types";

const account = vi.hoisted(() => ({
	importLegacyProviderKey: vi.fn(),
	listProviderCredentials: vi.fn(),
	saveProviderCredential: vi.fn(),
	removeProviderCredential: vi.fn(),
	testProviderCredential: vi.fn(),
}));
vi.mock("@/lib/platform/runtime", () => ({ isDesktop: true }));
vi.mock("@/lib/services/account", () => ({ accountService: account }));
vi.mock("@/lib/services/library-catalog", () => ({
	libraryCatalog: { list: async () => [], onChange: async () => () => {} },
}));
vi.mock("@/lib/services/shelves", () => ({
	shelves: {
		importLegacy: async () => ({ imported: [], skipped: [] }),
	},
}));

const managerWith = (
	providers: SettingsSchema["metadataProviders"],
): SettingsManager & {
	read: <K extends SettingsKey>(key: K) => SettingsValue<K>;
} => {
	const backing = new Map<string, unknown>();
	const values: SettingsSchema = {
		...defaultSettings,
		settingsSchemaVersion: 6,
		metadataProviders: providers,
	};
	for (const [key, value] of Object.entries(values)) backing.set(key, value);
	return {
		initialize: async () => values,
		set: async (key, value) => {
			backing.set(key, value);
		},
		get: async <K extends SettingsKey>(key: K) =>
			backing.get(key) as SettingsValue<K>,
		read: <K extends SettingsKey>(key: K) =>
			backing.get(key) as SettingsValue<K>,
	};
};

const providers = (apiKey: string): SettingsSchema["metadataProviders"] => ({
	preferenceOrder: ["loc", "hardcover"],
	configs: {
		loc: { enabled: true, apiKey: "" },
		hardcover: { enabled: true, apiKey },
	},
	autoLookupOnImport: true,
});

beforeEach(() => {
	vi.resetAllMocks();
	account.listProviderCredentials.mockResolvedValue([
		{ provider: "hardcover" },
	]);
});

describe("desktop provider key handover", () => {
	it("imports the settings key into the vault and clears only the settings copy", async () => {
		account.importLegacyProviderKey.mockResolvedValue(undefined);
		const manager = managerWith(providers("legacy-key"));
		vi.resetModules();
		const { useSettings } = await import("./store");
		await useSettings.getState().init(manager);

		expect(account.importLegacyProviderKey).toHaveBeenCalledWith(
			"hardcover",
			"legacy-key",
		);
		expect(
			useSettings.getState().metadataProviders.configs.hardcover?.apiKey,
		).toBe("");
		expect(manager.read("metadataProviders").configs.hardcover?.apiKey).toBe(
			"",
		);
		expect(useSettings.getState().providerKeys.hardcover).toBe(true);
	});

	it("keeps the settings key when the import fails", async () => {
		account.importLegacyProviderKey.mockRejectedValue(new Error("vault busy"));
		account.listProviderCredentials.mockResolvedValue([]);
		const manager = managerWith(providers("legacy-key"));
		vi.resetModules();
		const { useSettings } = await import("./store");
		await useSettings.getState().init(manager);

		expect(
			useSettings.getState().metadataProviders.configs.hardcover?.apiKey,
		).toBe("legacy-key");
		expect(manager.read("metadataProviders").configs.hardcover?.apiKey).toBe(
			"legacy-key",
		);
	});

	it("does nothing when there is no settings key", async () => {
		const manager = managerWith(providers(""));
		vi.resetModules();
		const { useSettings } = await import("./store");
		await useSettings.getState().init(manager);
		expect(account.importLegacyProviderKey).not.toHaveBeenCalled();
	});
});
