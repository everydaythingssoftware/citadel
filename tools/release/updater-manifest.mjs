#!/usr/bin/env node
/**
 * Writes the Tauri updater's `latest.json` for a published release, from the
 * release's `.sig` assets.
 *
 *   node tools/release/updater-manifest.mjs <tag> <notes-file> > latest.json
 *
 * The Release workflow builds each platform in its own job. One job writes
 * this file after all of them, because jobs that each merged their platform
 * into the release's `latest.json` raced: one lost its entry, or failed.
 * Needs `gh`, signed in, and GH_REPO or a checkout.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Each signed bundle and the updater targets it serves: the bare target first, then its bundle type. */
export const UPDATER_BUNDLES = [
	{ suffix: "_amd64.AppImage", targets: ["linux-x86_64", "linux-x86_64-appimage"] },
	{ suffix: "_amd64.deb", targets: ["linux-x86_64-deb"] },
	{ suffix: "_arm64-setup.exe", targets: ["windows-aarch64", "windows-aarch64-nsis"] },
	{ suffix: "_x64-setup.exe", targets: ["windows-x86_64", "windows-x86_64-nsis"] },
	{ suffix: "_aarch64.app.tar.gz", targets: ["darwin-aarch64", "darwin-aarch64-app"] },
];

/**
 * The manifest for a release. `signatures` maps each `.sig` asset's name to
 * its contents. Throws when a bundle has no signature, so a release missing
 * a platform fails here instead of silently never updating that platform.
 */
export const updaterManifest = ({ version, notes, pubDate, downloadUrl, signatures }) => {
	const names = Object.keys(signatures);
	const platforms = {};
	for (const { suffix, targets } of UPDATER_BUNDLES) {
		const matches = names.filter((name) => name.endsWith(`${suffix}.sig`));
		if (matches.length !== 1)
			throw new Error(
				`expected one signature ending in ${suffix}.sig, found ${matches.length === 0 ? "none" : matches.join(", ")}`,
			);
		const [sig] = matches;
		const entry = {
			signature: signatures[sig].trim(),
			url: `${downloadUrl}/${sig.slice(0, -".sig".length)}`,
		};
		for (const target of targets) platforms[target] = entry;
	}
	return { version, notes, pub_date: pubDate, platforms };
};

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });

const main = () => {
	const [tag, notesFile] = process.argv.slice(2);
	if (!tag || !notesFile) {
		console.error("usage: updater-manifest.mjs <tag> <notes-file>");
		process.exit(2);
	}
	const release = JSON.parse(gh("release", "view", tag, "--json", "assets,url"));
	const signatures = Object.fromEntries(
		release.assets
			.filter((asset) => asset.name.endsWith(".sig"))
			.map((asset) => [
				asset.name,
				gh("release", "download", tag, "--pattern", asset.name, "--output", "-"),
			]),
	);
	const manifest = updaterManifest({
		version: tag.replace(/^v/, ""),
		notes: readFileSync(notesFile, "utf8").trim(),
		pubDate: new Date().toISOString(),
		downloadUrl: release.url.replace("/releases/tag/", "/releases/download/"),
		signatures,
	});
	process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
