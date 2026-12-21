import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "./types";

const ipc = vi.hoisted(() => ({
	commands: {
		clbCmdImportLegacySettings: vi.fn(),
		clbQuerySetting: vi.fn(),
		clbCmdSetSetting: vi.fn(),
	},
	settingsChanged: { listen: vi.fn() },
}));

vi.mock("@/bindings", () => ({
	commands: ipc.commands,
	events: { settingsChanged: ipc.settingsChanged },
}));

import { createTauriSettingsManager } from "./tauri";

const ok = <T>(data: T) => ({ status: "ok" as const, data });
const error = (message: string) => ({
	status: "error" as const,
	error: message,
});

beforeEach(() => {
	vi.resetAllMocks();
	ipc.commands.clbCmdImportLegacySettings.mockResolvedValue(ok(false));
	ipc.commands.clbCmdSetSetting.mockResolvedValue(ok(null));
});

describe("desktop settings in citadel.db", () => {
	it("imports legacy settings, reads stored values and seeds missing defaults", async () => {
		ipc.commands.clbCmdImportLegacySettings.mockResolvedValue(ok(true));
		const stored = new Map([
			["theme", JSON.stringify("dark")],
			["sharing", JSON.stringify({ target: "localNetworks", port: 1234 })],
		]);
		ipc.commands.clbQuerySetting.mockImplementation(async (key: string) =>
			ok(stored.get(key) ?? null),
		);
		ipc.commands.clbCmdSetSetting.mockImplementation(
			async (key: string, value: string) => {
				stored.set(key, value);
				return ok(null);
			},
		);

		const manager = createTauriSettingsManager(defaultSettings);
		const initial = await manager.initialize();

		expect(ipc.commands.clbCmdImportLegacySettings).toHaveBeenCalledTimes(1);
		expect(initial.theme).toBe("dark");
		expect(initial.sharing.port).toBe(1234);
		expect(initial.startFullscreen).toBe(false);
		expect(stored.get("startFullscreen")).toBe("false");
		expect(initial.smartShelves).toEqual(defaultSettings.smartShelves);
		expect(ipc.commands.clbCmdSetSetting).not.toHaveBeenCalledWith(
			"theme",
			expect.anything(),
		);
	});

	it("returns a stored value and throws for a missing key", async () => {
		ipc.commands.clbQuerySetting.mockImplementation(async (key: string) =>
			key === "theme" ? ok(JSON.stringify("light")) : ok(null),
		);
		const manager = createTauriSettingsManager(defaultSettings);

		expect(await manager.get("theme")).toBe("light");
		await expect(manager.get("hiddenUpdateVersion")).rejects.toThrow(
			"Settings store missing key hiddenUpdateVersion",
		);
	});

	it("serializes writes and surfaces command errors", async () => {
		const manager = createTauriSettingsManager(defaultSettings);

		await manager.set("sharing", {
			target: "allInterfaces",
			port: 9028,
			authenticationEnabled: true,
			username: "reader",
		});
		expect(ipc.commands.clbCmdSetSetting).toHaveBeenCalledWith(
			"sharing",
			JSON.stringify({
				target: "allInterfaces",
				port: 9028,
				authenticationEnabled: true,
				username: "reader",
			}),
		);

		ipc.commands.clbCmdSetSetting.mockResolvedValue(error("disk full"));
		await expect(manager.set("theme", "dark")).rejects.toThrow("disk full");
	});

	it("mirrors another window's saved changes and ignores unknown keys", async () => {
		let listener: ((event: { payload: unknown }) => void) | undefined;
		const unlisten = vi.fn();
		ipc.settingsChanged.listen.mockImplementation(async (callback) => {
			listener = callback;
			return unlisten;
		});
		const manager = createTauriSettingsManager(defaultSettings);
		const changes: Array<[string, unknown]> = [];
		const stop = await manager.onChange?.((key, value) =>
			changes.push([key, value]),
		);
		expect(ipc.settingsChanged.listen).toHaveBeenCalledTimes(1);

		listener?.({
			payload: { key: "theme", valueJson: JSON.stringify("dark") },
		});
		listener?.({
			payload: { key: "unknownKey", valueJson: JSON.stringify(true) },
		});
		expect(changes).toEqual([["theme", "dark"]]);

		stop?.();
		expect(unlisten).toHaveBeenCalledTimes(1);
	});
});
