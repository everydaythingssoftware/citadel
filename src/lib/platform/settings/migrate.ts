import { rulesFromShelfFilter } from "@/lib/shelves";
import type { MetadataProvidersSettings, SettingsSchema } from "./types";
import { defaultSettings } from "./types";

/** The current settings schema version. Bump when the shape changes. */
export const CURRENT_SCHEMA_VERSION = 6;

/**
 * The version pure migrations reach. v5 -> v6 (importing shelves into
 * citadel.db and clearing them) needs the desktop backend, so settings init
 * performs it and only bumps to v6 once the import succeeds.
 */
export const PURE_SCHEMA_VERSION = 5;

/**
 * v0 -> v1: fold the flat `hardcoverApiKey` / `hardcoverAutoLookup` keys into
 * the provider-aware `metadataProviders` block. Hardcover becomes enabled iff a
 * key was present; the keyless library providers default on.
 */
const migrateV0toV1 = (raw: SettingsSchema): SettingsSchema => {
	const hadHardcoverKey = raw.hardcoverApiKey.trim().length > 0;
	return {
		...raw,
		settingsSchemaVersion: 1,
		metadataProviders: {
			preferenceOrder: ["loc", "dnb", "openlibrary", "hardcover"],
			autoLookupOnImport: raw.hardcoverAutoLookup,
			configs: {
				loc: { enabled: true, apiKey: "" },
				dnb: { enabled: true, apiKey: "" },
				openlibrary: { enabled: true, apiKey: "" },
				hardcover: { enabled: hadHardcoverKey, apiKey: raw.hardcoverApiKey },
			},
		},
	};
};

/** v1 -> v2: add the K10plus provider (keyless, enabled), preserving the user's
 * existing toggles and order. Inserted after DNB, the nearest peer. */
const migrateV1toV2 = (raw: SettingsSchema): SettingsSchema => {
	const previous = raw.metadataProviders;
	if (previous.configs.k10plus) {
		return { ...raw, settingsSchemaVersion: 2 };
	}

	const order = [...previous.preferenceOrder];
	if (!order.includes("k10plus")) {
		const dnbIndex = order.indexOf("dnb");
		const insertAt =
			dnbIndex === -1 ? Math.max(order.length - 1, 0) : dnbIndex + 1;
		order.splice(insertAt, 0, "k10plus");
	}

	const metadataProviders: MetadataProvidersSettings = {
		...previous,
		preferenceOrder: order,
		configs: {
			...previous.configs,
			k10plus: { enabled: true, apiKey: "" },
		},
	};
	return { ...raw, settingsSchemaVersion: 2, metadataProviders };
};

/** v2 -> v3: add the OPDS sharing block (local-network mode, port 8080, auth
 * off, no username). Existing installs have never shared, so defaults only. */
const migrateV2toV3 = (raw: SettingsSchema): SettingsSchema => ({
	...raw,
	settingsSchemaVersion: 3,
	sharing: {
		target: "localNetworks",
		port: 8080,
		authenticationEnabled: false,
		username: "",
	},
});

/** v3 -> v4: move the sharing port off the crowded 8080 (Calibre's own
 * server's default) to an uncommon high port, and normalize the sharing
 * block against partial writes or a tagged `target` shape from an abandoned
 * serialization experiment. Only the untouched default port is migrated — a
 * port the user actually chose is left alone. */
const migrateV3toV4 = (raw: SettingsSchema): SettingsSchema => {
	const fallback = defaultSettings.sharing;
	const sharing = { ...fallback, ...(raw.sharing ?? {}) };
	const rawTarget = sharing.target as unknown;
	sharing.target =
		rawTarget === "allInterfaces" || rawTarget === "localNetworks"
			? rawTarget
			: fallback.target;
	if ((raw.sharing?.port ?? 8080) !== 8080) {
		return { ...raw, settingsSchemaVersion: 4, sharing };
	}
	return {
		...raw,
		settingsSchemaVersion: 4,
		sharing: { ...sharing, port: 9028 },
	};
};

/** v4 -> v5: give every shelf its filter rules, an all-of expression of
 * its flat fields, through `shelfLists` so deprecated single-value fields
 * are read. Flat fields stay as they are, so older apps still show the same
 * shelf; from v5 on `rules` is the source of truth. */
const migrateV4toV5 = (raw: SettingsSchema): SettingsSchema => ({
	...raw,
	settingsSchemaVersion: 5,
	smartShelves: raw.smartShelves.map((shelf) => ({
		...shelf,
		filter: {
			...shelf.filter,
			rules: shelf.filter.rules ?? rulesFromShelfFilter(shelf.filter),
		},
	})),
});

/**
 * Bring a loaded settings object through the pure schema migrations, stopping
 * at v5; the shelves import into citadel.db (v6) is imperative in settings init.
 * Gated on an explicit version, not value-equality with defaults — the very
 * defaults these changes introduce would otherwise make the gate unreliable.
 */
export const migrateSettings = (raw: SettingsSchema): SettingsSchema => {
	let settings = raw;
	if ((settings.settingsSchemaVersion ?? 0) < 1) {
		settings = migrateV0toV1(settings);
	}
	if (settings.settingsSchemaVersion < 2) {
		settings = migrateV1toV2(settings);
	}
	if (settings.settingsSchemaVersion < 3) {
		settings = migrateV2toV3(settings);
	}
	if (settings.settingsSchemaVersion < 4) {
		settings = migrateV3toV4(settings);
	}
	if (settings.settingsSchemaVersion < 5) {
		settings = migrateV4toV5(settings);
	}
	return settings;
};
