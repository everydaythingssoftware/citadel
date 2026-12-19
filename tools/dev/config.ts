import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
	DEFAULT_FIXTURE_SIZE,
	type FixtureSize,
	isFixtureSize,
} from "../fixtures/presets";

export const LOCAL_CONFIG_FILENAME = "citadel-dev.local.json";
export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_PASSWORD = "citadel-dev";

export interface LocalDevConfig {
	autoSeed: boolean;
	fakeHardcover: boolean;
	preset: FixtureSize;
	libraryPath: string | null;
	serverAdmin: {
		username: string;
		password: string;
	};
	sourceFile: string | null;
}

interface RawLocalDevConfig {
	autoSeed?: unknown;
	fakeHardcover?: unknown;
	preset?: unknown;
	libraryPath?: unknown;
	serverAdmin?: {
		username?: unknown;
		password?: unknown;
	};
}

const expandHome = (value: string, home: string): string =>
	value === "~"
		? home
		: value.startsWith("~/") || value.startsWith("~\\")
			? path.join(home, value.slice(2))
			: value;

export const parseLocalDevConfig = (
	raw: RawLocalDevConfig,
	sourceFile: string | null = null,
	home: string = homedir(),
): LocalDevConfig => {
	const autoSeed = typeof raw.autoSeed === "boolean" ? raw.autoSeed : true;
	const fakeHardcover =
		typeof raw.fakeHardcover === "boolean" ? raw.fakeHardcover : true;
	const preset =
		typeof raw.preset === "string" && isFixtureSize(raw.preset)
			? raw.preset
			: DEFAULT_FIXTURE_SIZE;
	const rawLibrary =
		typeof raw.libraryPath === "string" && raw.libraryPath.trim().length > 0
			? expandHome(raw.libraryPath.trim(), home)
			: null;
	const username =
		typeof raw.serverAdmin?.username === "string" &&
		raw.serverAdmin.username.trim().length > 0
			? raw.serverAdmin.username.trim()
			: DEFAULT_ADMIN_USERNAME;
	const password =
		typeof raw.serverAdmin?.password === "string" &&
		raw.serverAdmin.password.length >= 8
			? raw.serverAdmin.password
			: DEFAULT_ADMIN_PASSWORD;

	return {
		autoSeed,
		fakeHardcover,
		preset,
		libraryPath: rawLibrary,
		serverAdmin: { username, password },
		sourceFile,
	};
};

/**
 * Loads optional uncommitted `citadel-dev.local.json`, checking the current
 * checkout first and then the primary repository root so one file in the main
 * checkout applies across every linked worktree / jj workspace.
 */
export const loadLocalDevConfig = (
	searchRoots: readonly string[],
	home: string = homedir(),
): LocalDevConfig => {
	const seen = new Set<string>();
	for (const root of searchRoots) {
		const resolved = path.resolve(root);
		if (seen.has(resolved)) continue;
		seen.add(resolved);
		const candidate = path.join(resolved, LOCAL_CONFIG_FILENAME);
		if (!existsSync(candidate)) continue;
		const parsed = JSON.parse(
			readFileSync(candidate, "utf8"),
		) as RawLocalDevConfig;
		return parseLocalDevConfig(parsed, candidate, home);
	}
	return parseLocalDevConfig({}, null, home);
};
