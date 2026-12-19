import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	DEFAULT_ADMIN_PASSWORD,
	DEFAULT_ADMIN_USERNAME,
	LOCAL_CONFIG_FILENAME,
	loadLocalDevConfig,
	parseLocalDevConfig,
} from "./config";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
	const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "citadel-cfg-")));
	tempDirs.push(dir);
	return dir;
};

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe("parseLocalDevConfig", () => {
	it("applies defaults when fields are omitted or invalid", () => {
		const config = parseLocalDevConfig({
			preset: "huge",
			serverAdmin: { password: "short" },
		});
		expect(config).toEqual({
			autoSeed: true,
			fakeHardcover: true,
			preset: "small",
			libraryPath: null,
			serverAdmin: {
				username: DEFAULT_ADMIN_USERNAME,
				password: DEFAULT_ADMIN_PASSWORD,
			},
			sourceFile: null,
		});
	});

	it("expands leading ~ in libraryPath", () => {
		const config = parseLocalDevConfig(
			{
				autoSeed: false,
				fakeHardcover: false,
				preset: "large",
				libraryPath: "~/Sample Books",
				serverAdmin: { username: "phil", password: "long-dev-password" },
			},
			"/repo/citadel-dev.local.json",
			"/Users/phil",
		);
		expect(config.autoSeed).toBe(false);
		expect(config.fakeHardcover).toBe(false);
		expect(config.preset).toBe("large");
		expect(config.libraryPath).toBe(path.join("/Users/phil", "Sample Books"));
		expect(config.serverAdmin).toEqual({
			username: "phil",
			password: "long-dev-password",
		});
	});
});

describe("loadLocalDevConfig", () => {
	it("prefers the worktree config and falls back to the primary repo root", () => {
		const base = makeTempDir();
		const primary = path.join(base, "citadel");
		const worktree = path.join(base, "wt-a");
		mkdirSync(primary, { recursive: true });
		mkdirSync(worktree, { recursive: true });

		writeFileSync(
			path.join(primary, LOCAL_CONFIG_FILENAME),
			JSON.stringify({ preset: "large", autoSeed: true }),
		);

		const inherited = loadLocalDevConfig([worktree, primary]);
		expect(inherited.preset).toBe("large");
		expect(inherited.sourceFile).toBe(
			path.join(primary, LOCAL_CONFIG_FILENAME),
		);

		writeFileSync(
			path.join(worktree, LOCAL_CONFIG_FILENAME),
			JSON.stringify({ autoSeed: false }),
		);

		const overridden = loadLocalDevConfig([worktree, primary]);
		expect(overridden.autoSeed).toBe(false);
		expect(overridden.sourceFile).toBe(
			path.join(worktree, LOCAL_CONFIG_FILENAME),
		);
	});
});
