import type {
	SettingsKey,
	SettingsManager,
	SettingsSchema,
	SettingsValue,
} from "./types";

const setSetting = <K extends SettingsKey>(
	target: SettingsSchema,
	key: K,
	value: SettingsValue<K>,
) => {
	target[key] = value;
};

export const createWebSettingsManager = (
	defaultSettings: SettingsSchema,
): SettingsManager => {
	return {
		initialize: () => {
			// Browser shelves are dropped (ADR 0024): never read or keep legacy ones.
			localStorage.removeItem("smartShelves");
			// Set default values for missing keys, leaving shelf storage alone.
			for (const [key, value] of Object.entries(defaultSettings)) {
				if (key === "smartShelves") continue;
				if (localStorage.getItem(key) === null) {
					localStorage.setItem(key, JSON.stringify(value));
				}
			}

			// Return fresh values from localStorage
			const initialSettings = {} as SettingsSchema;
			for (const key of Object.keys(defaultSettings) as SettingsKey[]) {
				if (key === "smartShelves") {
					initialSettings.smartShelves = [];
					continue;
				}
				const item = localStorage.getItem(key);

				const parsed = item
					? (JSON.parse(item) as SettingsValue<typeof key>)
					: defaultSettings[key];

				setSetting(initialSettings, key, parsed);
			}

			return Promise.resolve(initialSettings);
		},

		set: <K extends SettingsKey>(key: K, value: SettingsValue<K>) => {
			if (key === "smartShelves") {
				localStorage.removeItem("smartShelves");
				return Promise.resolve();
			}
			localStorage.setItem(key, JSON.stringify(value));

			return Promise.resolve();
		},

		get: <K extends SettingsKey>(key: K) => {
			if (key === "smartShelves")
				return Promise.resolve([] as unknown as SettingsValue<K>);
			const item = localStorage.getItem(key);

			if (!item) {
				throw new Error(
					`Settings store missing key ${key} -- expected it to have been initialized to default value, at least.`,
				);
			}

			const parsed = JSON.parse(item) as SettingsValue<K>;

			return Promise.resolve(parsed);
		},
	};
};
