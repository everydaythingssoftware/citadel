import { describe, expect, it } from "vitest";
// @ts-expect-error plain script, no types
import {
	UPDATER_BUNDLES,
	updaterManifest,
} from "../release/updater-manifest.mjs";

const downloadUrl = "https://example.test/releases/download/v1.2.3";
const signatures = {
	"Citadel_1.2.3_amd64.AppImage.sig": "appimage-sig\n",
	"Citadel_1.2.3_amd64.deb.sig": "deb-sig",
	"Citadel_1.2.3_arm64-setup.exe.sig": "arm-sig",
	"Citadel_1.2.3_x64-setup.exe.sig": "x64-sig",
	"Citadel_aarch64.app.tar.gz.sig": "mac-sig",
};
const manifest = (sigs: Record<string, string>) =>
	updaterManifest({
		version: "1.2.3",
		notes: "Notes.",
		pubDate: "2026-12-12T00:00:00.000Z",
		downloadUrl,
		signatures: sigs,
	});

describe("updaterManifest", () => {
	it("lists every updater target with its bundle's signature and download", () => {
		const { platforms, ...rest } = manifest(signatures);
		expect(rest).toEqual({
			version: "1.2.3",
			notes: "Notes.",
			pub_date: "2026-12-12T00:00:00.000Z",
		});
		expect(Object.keys(platforms).sort()).toEqual(
			UPDATER_BUNDLES.flatMap(
				(bundle: { targets: string[] }) => bundle.targets,
			).sort(),
		);
		expect(platforms["windows-x86_64"]).toEqual({
			signature: "x64-sig",
			url: `${downloadUrl}/Citadel_1.2.3_x64-setup.exe`,
		});
		expect(platforms["windows-x86_64-nsis"]).toEqual(
			platforms["windows-x86_64"],
		);
		expect(platforms["linux-x86_64"]).toEqual({
			signature: "appimage-sig",
			url: `${downloadUrl}/Citadel_1.2.3_amd64.AppImage`,
		});
		expect(platforms["linux-x86_64-deb"].url).toBe(
			`${downloadUrl}/Citadel_1.2.3_amd64.deb`,
		);
		expect(platforms["darwin-aarch64"].url).toBe(
			`${downloadUrl}/Citadel_aarch64.app.tar.gz`,
		);
	});

	it("refuses a release that is missing a platform's signature", () => {
		const { "Citadel_1.2.3_x64-setup.exe.sig": _missing, ...rest } = signatures;
		expect(() => manifest(rest)).toThrow(/_x64-setup\.exe\.sig, found none/);
	});

	it("finds a nightly's bundles, whose names carry the nightly version", () => {
		const nightly = Object.fromEntries(
			Object.entries(signatures).map(([name, sig]) => [
				name.replace("1.2.3", "1.2.3-nightly.20261212.301"),
				sig,
			]),
		);
		expect(manifest(nightly).platforms["linux-x86_64-deb"].url).toBe(
			`${downloadUrl}/Citadel_1.2.3-nightly.20261212.301_amd64.deb`,
		);
	});
});
