import { existsSync, readFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import path from "node:path";

/** Machine-local cache for optional public-domain EPUBs and covers (never committed). */
export const fixtureCacheDir = (
	os: NodeJS.Platform = platform(),
	env: NodeJS.ProcessEnv = process.env,
	home: string = homedir(),
): string => {
	if (env.CITADEL_FIXTURES_CACHE?.trim()) {
		return path.resolve(env.CITADEL_FIXTURES_CACHE.trim());
	}
	const pathApi = os === "win32" ? path.win32 : path.posix;
	if (os === "win32") {
		const base = env.LOCALAPPDATA || pathApi.join(home, "AppData", "Local");
		return pathApi.join(base, "citadel-fixtures", "gutenberg");
	}
	const base = env.XDG_CACHE_HOME || pathApi.join(home, ".cache");
	return pathApi.join(base, "citadel-fixtures", "gutenberg");
};

export const cachedEpubPath = (gutenbergId: number, cacheDir: string): string =>
	path.join(cacheDir, `${gutenbergId}.epub`);

export const cachedCoverPath = (
	gutenbergId: number,
	cacheDir: string,
): string => path.join(cacheDir, `${gutenbergId}.cover.jpg`);

export const readCachedBookAssets = (
	gutenbergId: number | undefined,
	cacheDir: string = fixtureCacheDir(),
): { epub?: Buffer; cover?: Buffer } => {
	if (gutenbergId === undefined) return {};
	const epubFile = cachedEpubPath(gutenbergId, cacheDir);
	const coverFile = cachedCoverPath(gutenbergId, cacheDir);
	return {
		epub: existsSync(epubFile) ? readFileSync(epubFile) : undefined,
		cover: existsSync(coverFile) ? readFileSync(coverFile) : undefined,
	};
};
