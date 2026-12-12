import { describe, expect, it } from "vitest";
import { browserSettingsSections, SettingsSection } from "./settings-sections";

describe("browserSettingsSections", () => {
	const reader = {
		administrator: false,
		providerKeysOnServer: false,
		os: "macos",
	} as const;

	it("offers General and Keyboard shortcuts to a reader", () => {
		expect(browserSettingsSections(reader)).toEqual([
			SettingsSection.general,
			SettingsSection.shortcuts,
		]);
	});

	it("adds Server for an administrator and Sources when the server holds keys", () => {
		expect(
			browserSettingsSections({
				...reader,
				administrator: true,
				providerKeysOnServer: true,
			}),
		).toEqual([
			SettingsSection.general,
			SettingsSection.server,
			SettingsSection.metadata,
			SettingsSection.shortcuts,
		]);
	});

	it("leaves out Keyboard shortcuts on phones and tablets", () => {
		for (const os of ["ios", "android"] as const) {
			expect(browserSettingsSections({ ...reader, os })).not.toContain(
				SettingsSection.shortcuts,
			);
		}
	});
});
