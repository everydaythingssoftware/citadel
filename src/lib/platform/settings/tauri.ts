import { commands, events } from "@/bindings";
import type {
	SettingsKey,
	SettingsManager,
	SettingsSchema,
	SettingsValue,
} from "./types";

const unwrap = <T>(
	result: { status: "ok"; data: T } | { status: "error"; error: string },
): T => {
	if (result.status === "error") throw new Error(result.error);
	return result.data;
};

const parseValue = <T>(key: string, raw: string | null): T => {
	if (raw === null) throw new Error(`Settings store missing key ${key}`);
	return JSON.parse(raw) as T;
};

export const createTauriSettingsManager = (
	defaultSettings: SettingsSchema,
): SettingsManager => {
	type MutableSettings = {
		-readonly [K in keyof SettingsSchema]: SettingsSchema[K];
	};
	return {
		initialize: async () => {
			// One-time move of the old settings.json store into citadel.db,
			// before reading or seeding defaults.
			unwrap(await commands.clbCmdImportLegacySettings());

			const initialSettings = {} as MutableSettings;
			for (const [key, defaultValue] of Object.entries(defaultSettings)) {
				const settingKey = key as SettingsKey;
				let raw = unwrap(await commands.clbQuerySetting(settingKey));
				if (raw === null) {
					unwrap(
						await commands.clbCmdSetSetting(
							settingKey,
							JSON.stringify(defaultValue),
						),
					);
					raw = JSON.stringify(defaultValue);
				}
				(initialSettings as Record<string, unknown>)[settingKey] = parseValue(
					settingKey,
					raw,
				);
			}
			return initialSettings as SettingsSchema;
		},

		set: async <K extends SettingsKey>(key: K, value: SettingsValue<K>) => {
			unwrap(await commands.clbCmdSetSetting(key, JSON.stringify(value)));
		},

		get: async <K extends SettingsKey>(key: K) => {
			const raw = unwrap(await commands.clbQuerySetting(key));
			return parseValue<SettingsValue<K>>(key, raw);
		},

		onChange: async (callback) => {
			const unlisten = await events.settingsChanged.listen((event) => {
				const { key, valueJson } = event.payload;
				if (key in defaultSettings) {
					callback(
						key as SettingsKey,
						JSON.parse(valueJson) as SettingsSchema[SettingsKey],
					);
				}
			});
			return unlisten;
		},
	};
};
