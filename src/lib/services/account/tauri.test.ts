import { beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
	clbQueryProviderCredentials: vi.fn(),
	clbCmdSaveProviderCredential: vi.fn(),
	clbCmdDeleteProviderCredential: vi.fn(),
	clbCmdImportLegacyProviderKey: vi.fn(),
}));
const metadata = vi.hoisted(() => ({ test: vi.fn() }));
vi.mock("@/bindings", () => ({ commands: ipc }));
vi.mock("@/lib/services/metadata", () => ({ metadataService: metadata }));

import { tauriAccountService } from "./tauri";

const info = {
	provider: "hardcover",
	displayName: "Hardcover",
	accountName: "reader",
	createdAt: 1_700_000_000,
	verifiedAt: 1_700_000_100,
	needsReentry: false,
};

beforeEach(() => {
	vi.resetAllMocks();
});

describe("desktop account service", () => {
	it("lists, saves, removes and imports vault credentials through commands", async () => {
		ipc.clbQueryProviderCredentials.mockResolvedValue({
			status: "ok",
			data: [info],
		});
		ipc.clbCmdSaveProviderCredential.mockResolvedValue({
			status: "ok",
			data: info,
		});
		ipc.clbCmdDeleteProviderCredential.mockResolvedValue({
			status: "ok",
			data: true,
		});
		ipc.clbCmdImportLegacyProviderKey.mockResolvedValue({
			status: "ok",
			data: null,
		});

		const listed = await tauriAccountService.listProviderCredentials();
		expect(listed).toEqual([
			{
				provider: "hardcover",
				displayName: "Hardcover",
				accountName: "reader",
				createdAt: new Date(1_700_000_000_000),
				verifiedAt: new Date(1_700_000_100_000),
				needsReentry: false,
			},
		]);
		expect(
			await tauriAccountService.saveProviderCredential("hardcover", "token"),
		).toEqual(listed[0]);
		expect(ipc.clbCmdSaveProviderCredential).toHaveBeenCalledWith(
			"hardcover",
			"token",
		);
		await tauriAccountService.removeProviderCredential("hardcover");
		expect(ipc.clbCmdDeleteProviderCredential).toHaveBeenCalledWith(
			"hardcover",
		);
		await tauriAccountService.importLegacyProviderKey?.("hardcover", "old");
		expect(ipc.clbCmdImportLegacyProviderKey).toHaveBeenCalledWith(
			"hardcover",
			"old",
		);
	});

	it("reports command errors and tests the saved vault key", async () => {
		ipc.clbCmdSaveProviderCredential.mockResolvedValue({
			status: "error",
			error: "Hardcover didn't accept that API key",
		});
		await expect(
			tauriAccountService.saveProviderCredential("hardcover", "bad"),
		).rejects.toThrow("didn't accept");
		metadata.test.mockResolvedValue({ ok: true, message: "ok" });
		expect(
			await tauriAccountService.testProviderCredential("hardcover"),
		).toEqual({ ok: true, message: "ok" });
		expect(metadata.test).toHaveBeenCalledWith("hardcover", "");
	});
});
