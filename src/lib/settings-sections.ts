import {
	isTouchOperatingSystem,
	type OperatingSystem,
} from "@/lib/platform/os";

/** The sections of the web app's Settings page. */
export const SettingsSection = {
	general: "general",
	server: "server",
	metadata: "metadata",
	shortcuts: "shortcuts",
} as const;
export type TSettingsSection =
	(typeof SettingsSection)[keyof typeof SettingsSection];

export const SETTINGS_SECTION_LABELS: Record<TSettingsSection, string> = {
	general: "General",
	server: "Server",
	metadata: "Sources",
	shortcuts: "Keyboard shortcuts",
};

export interface BrowserSettingsContext {
	administrator: boolean;
	providerKeysOnServer: boolean;
	os: OperatingSystem;
}

/** The sections the browser's Settings page offers. Phones and tablets have no shortcuts. */
export const browserSettingsSections = ({
	administrator,
	providerKeysOnServer,
	os,
}: BrowserSettingsContext): readonly TSettingsSection[] => [
	SettingsSection.general,
	...(administrator ? [SettingsSection.server] : []),
	...(providerKeysOnServer ? [SettingsSection.metadata] : []),
	...(isTouchOperatingSystem(os) ? [] : [SettingsSection.shortcuts]),
];
