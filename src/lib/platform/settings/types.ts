import type { BookSequence, MetadataProvider, ReadState } from "@/bindings";

// Owned here (not in the library-view store) so the platform settings layer
// never depends on the stores layer; the store re-exports it.
export type LibraryBookSortOrderKey =
	| "nameAz"
	| "nameZa"
	| "authorAz"
	| "authorZa"
	| "addedNewest"
	| "addedOldest";

export interface LibraryPath {
	id: string;
	displayName: string;
	absolutePath: string;
}

/** A shelf's value lists, as named in its `anyOf`. */
export type ShelfListField =
	| "authors"
	| "series"
	| "tags"
	| "publishers"
	| "languages"
	| "formats";

/** How a shelf's filter rules combine: all of them, or any one. */
export type ShelfRuleMatch = "all" | "any";

/** A condition's verb, as the filter chips read it. */
export type ShelfFilterVerb = "is" | "isNot" | "allOf" | "anyOf" | "noneOf";

export type ShelfFilterField = ShelfListField | "status" | "sequence";

export type ShelfFilterValue = string | number;

/** One condition of a shelf's rules. */
export interface ShelfRuleCondition {
	kind: "condition";
	field: ShelfFilterField;
	verb: ShelfFilterVerb;
	/** Values in the field's terms; `":none"` is the None value. */
	values: ShelfFilterValue[];
}

/** A group of conditions combining by its own match. One level today. */
export interface ShelfRuleGroup {
	kind: "group";
	match: ShelfRuleMatch;
	items: ShelfRuleItem[];
}

export type ShelfRuleItem = ShelfRuleCondition | ShelfRuleGroup;

/**
 * A shelf's filter expression, settings-owned so settings don't depend on
 * wire shapes. It is the one canonical filter expression shape.
 */
export interface ShelfRules {
	match: ShelfRuleMatch;
	items: ShelfRuleItem[];
}

export interface SmartShelfFilter {
	query: string;
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	/**
	 * Optional so shelves saved before these filters existed stay valid.
	 * Every one must match: two languages means books in both.
	 */
	languages?: string[];
	formats?: string[];
	sequence?: BookSequence | null;
	readState?: ReadState | null;
	/**
	 * Authors, series, tags and publishers the shelf keeps (library ids);
	 * each book must have all of them. Optional so older shelves stay valid.
	 */
	authorIds?: string[];
	seriesIds?: number[];
	tagIds?: number[];
	publisherIds?: number[];
	/**
	 * Values the shelf leaves out: each book must have none of them.
	 * Optional, as everything above, so older shelves stay valid.
	 */
	excludedAuthorIds?: string[];
	excludedSeriesIds?: number[];
	excludedTagIds?: number[];
	excludedPublisherIds?: number[];
	excludedLanguages?: string[];
	excludedFormats?: string[];
	/** Lists whose values combine by any rather than all. */
	anyOf?: ShelfListField[];
	/**
	 * Lists where having no value counts as one more value ("Series is
	 * None"); with other values of the list, any of them will do.
	 */
	emptyFields?: ShelfListField[];
	/** Lists where a book must have some value ("Series is not None"). */
	excludedEmptyFields?: ShelfListField[];
	/**
	 * The shelf's filter expression, from settings schema v5 on the source
	 * of truth. Flat fields stay for older versions that ignore rules.
	 */
	rules?: ShelfRules;
	/**
	 * Books on the shelf whatever its rules say (library book ids), unless
	 * left out. Optional, as everything above, so older shelves stay valid.
	 */
	includedBookIds?: string[];
	/** Books never on the shelf, whatever its rules say. */
	excludedBookIds?: string[];
	/** @deprecated One of each, as shelves saved before lists; read only. */
	language?: string | null;
	/** @deprecated See `language`. */
	format?: string | null;
	/** @deprecated See `language`. */
	authorId?: string;
	/** @deprecated See `language`. */
	seriesId?: number;
	/** @deprecated See `language`. */
	tagId?: number;
	/** @deprecated See `language`. */
	publisherId?: number;
	/**
	 * Calibre UUID of the library those ids belong to; set only alongside
	 * them. Such a shelf is listed only in that library.
	 */
	libraryId?: string;
}

export interface SmartShelf {
	id: string;
	name: string;
	filter: SmartShelfFilter;
}

/** Per-provider configuration. `apiKey` is unused by the keyless providers. */
export interface ProviderConfig {
	enabled: boolean;
	apiKey: string;
}

export interface MetadataProvidersSettings {
	/** Providers in the user's preference order (winner-takes-all on dedupe). */
	preferenceOrder: MetadataProvider[];
	configs: Partial<Record<MetadataProvider, ProviderConfig>>;
	/** Auto-look-up metadata when importing a file that carries an ISBN. */
	autoLookupOnImport: boolean;
}

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
/** Where the OPDS server listens. `allInterfaces` additionally requires
 * credentials (see the sharing pane); `localNetworks` never does. */
export type SharingTarget = "localNetworks" | "allInterfaces";

export interface SharingSettings {
	target: SharingTarget;
	port: number;
	authenticationEnabled: boolean;
	username: string;
}

export interface SettingsSchema {
	theme: "dark" | "light" | "auto";
	startFullscreen: boolean;
	autoUpdateCheckingEnabled: boolean;
	hasCompletedFirstLaunch: boolean;
	activeLibraryId: string;
	/**
	 * Legacy: the library list now lives in citadel.db (ADR 0009). A list
	 * found here is imported once on launch and then cleared.
	 */
	libraryPaths: LibraryPath[];
	/** @deprecated Read once at migration into `metadataProviders`; not written. */
	hardcoverApiKey: string;
	/** @deprecated Read once at migration into `metadataProviders`; not written. */
	hardcoverAutoLookup: boolean;
	/** "Hide Until Next Update" was chosen for this version. */
	hiddenUpdateVersion: string | null;
	/**
	 * @deprecated Shelves live in citadel.db. Desktop init imports and clears
	 * this once; nothing else reads or writes it.
	 */
	smartShelves: SmartShelf[];
	/** Bumped when the settings shape changes; gates one-time migrations. */
	settingsSchemaVersion: number;
	metadataProviders: MetadataProvidersSettings;
	sharing: SharingSettings;
}

export const defaultSettings: SettingsSchema = {
	theme: "auto",
	startFullscreen: false,
	autoUpdateCheckingEnabled: true,
	hasCompletedFirstLaunch: false,
	activeLibraryId: "",
	libraryPaths: [],
	hardcoverApiKey: "",
	hardcoverAutoLookup: false,
	hiddenUpdateVersion: null,
	smartShelves: [],
	// Starts at 0 (the unmigrated sentinel) so the one-time migration runs once
	// on every existing install; new installs migrate harmlessly from defaults.
	settingsSchemaVersion: 0,
	metadataProviders: {
		preferenceOrder: ["loc", "dnb", "k10plus", "openlibrary", "hardcover"],
		configs: {
			loc: { enabled: true, apiKey: "" },
			dnb: { enabled: true, apiKey: "" },
			k10plus: { enabled: true, apiKey: "" },
			openlibrary: { enabled: true, apiKey: "" },
			hardcover: { enabled: false, apiKey: "" },
		},
		autoLookupOnImport: false,
	},
	sharing: {
		target: "localNetworks",
		port: 9028,
		authenticationEnabled: false,
		username: "",
	},
};

export type SettingsKey = keyof SettingsSchema;
export type SettingsValue<K extends SettingsKey> = SettingsSchema[K];

export interface SettingsManager {
	initialize: () => Promise<SettingsSchema>;
	set: <K extends SettingsKey>(
		key: K,
		value: SettingsValue<K>,
	) => Promise<void>;
	get: <K extends SettingsKey>(key: K) => Promise<SettingsValue<K>>;
	/**
	 * Fires for every persisted change, including ones made from other windows
	 * sharing the same backing store. Returns an unsubscribe function.
	 */
	onChange?: (
		callback: (key: SettingsKey, value: SettingsSchema[SettingsKey]) => void,
	) => Promise<() => void>;
}
