import { describe, expect, it } from "vitest";
import {
	CURRENT_SCHEMA_VERSION,
	PURE_SCHEMA_VERSION,
	migrateSettings,
} from "./migrate";
import { defaultSettings, type SettingsSchema } from "./types";

const v0 = (overrides: Partial<SettingsSchema>): SettingsSchema => ({
	...defaultSettings,
	settingsSchemaVersion: 0,
	...overrides,
});

describe("migrateSettings", () => {
	it("migrates a configured Hardcover key into the provider block", () => {
		const result = migrateSettings(
			v0({ hardcoverApiKey: "secret-key", hardcoverAutoLookup: true }),
		);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		expect(result.metadataProviders.configs.hardcover).toEqual({
			enabled: true,
			apiKey: "secret-key",
		});
		expect(result.metadataProviders.autoLookupOnImport).toBe(true);
	});

	it("enables the keyless library providers (incl. K10plus) when migrating from v0", () => {
		const result = migrateSettings(v0({ hardcoverApiKey: "" }));
		expect(result.metadataProviders.configs.hardcover?.enabled).toBe(false);
		for (const id of ["loc", "dnb", "k10plus", "openlibrary"] as const) {
			expect(result.metadataProviders.configs[id]?.enabled).toBe(true);
		}
	});

	it("adds K10plus to an already-v1 install, preserving existing toggles", () => {
		const v1: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: 1,
			metadataProviders: {
				preferenceOrder: ["loc", "dnb", "openlibrary", "hardcover"],
				configs: {
					loc: { enabled: false, apiKey: "" }, // user turned LoC off
					dnb: { enabled: true, apiKey: "" },
					openlibrary: { enabled: true, apiKey: "" },
					hardcover: { enabled: true, apiKey: "kept" },
				},
				autoLookupOnImport: true,
			},
		};
		const result = migrateSettings(v1);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		// K10plus added and enabled, inserted right after DNB.
		expect(result.metadataProviders.configs.k10plus).toEqual({
			enabled: true,
			apiKey: "",
		});
		expect(result.metadataProviders.preferenceOrder).toEqual([
			"loc",
			"dnb",
			"k10plus",
			"openlibrary",
			"hardcover",
		]);
		// Existing choices untouched.
		expect(result.metadataProviders.configs.loc?.enabled).toBe(false);
		expect(result.metadataProviders.configs.hardcover?.apiKey).toBe("kept");
	});

	it("is a no-op once already at the current version", () => {
		const already: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: CURRENT_SCHEMA_VERSION,
			metadataProviders: {
				preferenceOrder: ["hardcover"],
				configs: { hardcover: { enabled: true, apiKey: "kept" } },
				autoLookupOnImport: true,
			},
		};
		expect(migrateSettings(already)).toBe(already);
	});

	it("adds the sharing block to a v2 install", () => {
		const v2: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: 2,
		};
		const result = migrateSettings(v2);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		expect(result.sharing).toEqual({
			target: "localNetworks",
			port: 9028,
			authenticationEnabled: false,
			username: "",
		});
	});

	it("moves an untouched 8080 sharing port to 9028 in v4", () => {
		const v3: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: 3,
			sharing: {
				target: "localNetworks",
				port: 8080,
				authenticationEnabled: true,
				username: "phil",
			},
		};
		const result = migrateSettings(v3);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		expect(result.sharing.port).toBe(9028);
		expect(result.sharing.authenticationEnabled).toBe(true);
		expect(result.sharing.username).toBe("phil");
	});

	it("leaves a chosen sharing port alone in v4", () => {
		const chosen: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: 3,
			sharing: {
				target: "allInterfaces",
				port: 54321,
				authenticationEnabled: true,
				username: "phil",
			},
		};
		const result = migrateSettings(chosen);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		expect(result.sharing.port).toBe(54321);
	});
});

describe("migrateV4toV5 shelf rules", () => {
	const v4 = (
		smartShelves: SettingsSchema["smartShelves"],
	): SettingsSchema => ({
		...defaultSettings,
		settingsSchemaVersion: 4,
		smartShelves,
	});

	it("turns every flat list shape into an all-of expression", () => {
		const shelf: SettingsSchema["smartShelves"][number] = {
			id: "s1",
			name: "Shape",
			filter: {
				query: "dune",
				sortOrder: "nameAz",
				hideRead: true,
				authorId: "a1",
				seriesIds: [2],
				tagId: 7,
				publisherIds: [3, 4],
				excludedTagIds: [8],
				language: "fra",
				formats: ["EPUB", "PDF"],
				excludedLanguages: ["eng"],
				anyOf: ["publishers", "formats"],
				emptyFields: ["series", "languages"],
				excludedEmptyFields: ["formats"],
				sequence: "InSeries",
				includedBookIds: ["40"],
				excludedBookIds: ["42"],
				libraryId: "lib",
			},
		};
		const result = migrateSettings(v4([shelf]));
		const migrated = result.smartShelves[0];
		expect(migrated?.filter.rules).toEqual({
			match: "all",
			items: [
				{ kind: "condition", field: "authors", verb: "is", values: ["a1"] },
				{
					kind: "condition",
					field: "series",
					verb: "anyOf",
					values: [":none", 2],
				},
				{ kind: "condition", field: "tags", verb: "is", values: [7] },
				{
					kind: "condition",
					field: "tags",
					verb: "isNot",
					values: [8],
				},
				{
					kind: "condition",
					field: "publishers",
					verb: "anyOf",
					values: [3, 4],
				},
				{
					kind: "condition",
					field: "languages",
					verb: "anyOf",
					values: [":none", "fra"],
				},
				{
					kind: "condition",
					field: "languages",
					verb: "isNot",
					values: ["eng"],
				},
				{
					kind: "condition",
					field: "formats",
					verb: "anyOf",
					values: ["EPUB", "PDF"],
				},
				{
					kind: "condition",
					field: "formats",
					verb: "isNot",
					values: [":none"],
				},
				{ kind: "condition", field: "status", verb: "is", values: ["Unread"] },
				{
					kind: "condition",
					field: "sequence",
					verb: "is",
					values: ["InSeries"],
				},
			],
		});
		// Flat fields stay as they were for older apps.
		expect(migrated?.filter).toMatchObject(shelf.filter);
	});

	it("keeps the flat fields unchanged and adds rules to each shelf", () => {
		const before = {
			id: "s",
			name: "Tags",
			filter: {
				query: "",
				sortOrder: "authorAz" as const,
				hideRead: false,
				tagIds: [1, 2],
				anyOf: ["tags" as const],
				emptyFields: ["publishers" as const],
			},
		};
		const result = migrateSettings(v4([before]));
		const after = result.smartShelves[0];
		expect(after?.filter).toMatchObject(before.filter);
		expect(after?.filter.rules).toEqual({
			match: "all",
			items: [
				{
					kind: "condition",
					field: "tags",
					verb: "anyOf",
					values: [1, 2],
				},
				{
					kind: "condition",
					field: "publishers",
					verb: "is",
					values: [":none"],
				},
			],
		});
	});

	it("is idempotent", () => {
		const once = migrateSettings(
			v4([
				{
					id: "s",
					name: "Shelf",
					filter: {
						query: "",
						sortOrder: "authorAz",
						hideRead: false,
						tagId: 3,
					},
				},
			]),
		);
		expect(migrateSettings(once)).toEqual(once);
		expect(migrateSettings(once)).toBe(once);
	});

	it("keeps unknown fields at the top level, shelf and filter", () => {
		const raw = v4([
			{
				id: "s",
				name: "Shelf",
				filter: {
					query: "",
					sortOrder: "authorAz",
					hideRead: false,
					tagId: 3,
				},
			},
		]) as SettingsSchema & { extraTop?: string };
		raw.extraTop = "kept";
		const shelf = raw.smartShelves[0] as (typeof raw.smartShelves)[number] & {
			extraShelf?: string;
		};
		shelf.extraShelf = "kept";
		(
			shelf.filter as typeof shelf.filter & { extraFilter?: string }
		).extraFilter = "kept";
		const result = migrateSettings(raw) as typeof raw;
		expect(result.extraTop).toBe("kept");
		expect(
			(result.smartShelves[0] as typeof shelf | undefined)?.extraShelf,
		).toBe("kept");
		expect(
			(
				result.smartShelves[0]?.filter as
					| (typeof shelf.filter & { extraFilter?: string })
					| undefined
			)?.extraFilter,
		).toBe("kept");
	});
});

describe("v5 -> v6 shelves move", () => {
	it("keeps legacy shelves intact in the pure migration for init to import", () => {
		const shelf: SettingsSchema["smartShelves"][number] = {
			id: "old-shelf",
			name: "Reading",
			filter: {
				query: "",
				sortOrder: "authorAz",
				hideRead: false,
				rules: { match: "all", items: [] },
			},
		};
		const v5: SettingsSchema = {
			...defaultSettings,
			settingsSchemaVersion: 5,
			smartShelves: [shelf],
		};
		const result = migrateSettings(v5);
		expect(result.settingsSchemaVersion).toBe(PURE_SCHEMA_VERSION);
		expect(result.smartShelves).toEqual([shelf]);
	});

	it("ships no built-in default shelf in settings defaults", () => {
		expect(defaultSettings.smartShelves).toEqual([]);
	});
});
