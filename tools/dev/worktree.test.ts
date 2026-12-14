import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	appDataDir,
	checkout,
	findBusyPorts,
	identifier,
	isFree,
	pruneWorktreeAppData,
} from "./worktree";

const tempDirs: string[] = [];
let savedInstance: string | undefined;

const makeTempDir = (): string => {
	const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "citadel-wt-")));
	tempDirs.push(dir);
	return dir;
};

beforeEach(() => {
	savedInstance = process.env.CITADEL_DEV_INSTANCE;
	delete process.env.CITADEL_DEV_INSTANCE;
});

afterEach(() => {
	if (savedInstance === undefined) {
		delete process.env.CITADEL_DEV_INSTANCE;
	} else {
		process.env.CITADEL_DEV_INSTANCE = savedInstance;
	}
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe("checkout", () => {
	it("treats a primary non-colocated jj workspace as main", () => {
		const root = path.join(makeTempDir(), "citadel");
		const nested = path.join(root, "src", "lib");
		mkdirSync(path.join(root, ".jj", "repo"), { recursive: true });
		mkdirSync(nested, { recursive: true });

		const at = checkout(nested);
		expect(at.root).toBe(root);
		expect(at.linked).toBe(false);
		expect(identifier(at)).toBe("software.everydaythings.citadel.dev");
	});

	it("detects a secondary jj workspace via its .jj/repo pointer file", () => {
		const root = path.join(makeTempDir(), "my-feature");
		const nested = path.join(root, "src");
		mkdirSync(path.join(root, ".jj"), { recursive: true });
		writeFileSync(path.join(root, ".jj", "repo"), "../citadel/.jj/repo");
		mkdirSync(nested, { recursive: true });

		const at = checkout(nested);
		expect(at.root).toBe(root);
		expect(at.linked).toBe(true);
		expect(at.slug).toMatch(/^my-feature-[0-9a-f]{6}$/);
		expect(identifier(at)).toBe(
			`software.everydaythings.citadel.dev.${at.slug}`,
		);
	});

	it("gives two worktrees with the same folder name distinct bundle IDs", () => {
		const base = makeTempDir();
		const first = path.join(base, "a", "feature");
		const second = path.join(base, "b", "feature");
		for (const dir of [first, second]) {
			mkdirSync(path.join(dir, ".jj"), { recursive: true });
			writeFileSync(path.join(dir, ".jj", "repo"), "../../citadel/.jj/repo");
		}

		const atA = checkout(first);
		const atB = checkout(second);
		expect(identifier(atA)).not.toBe(identifier(atB));

		const asInstance = checkout(first, "feature");
		expect(identifier(asInstance)).not.toBe(identifier(atA));
	});

	it("falls back to main defaults when neither git nor jj is present", () => {
		const plain = path.join(makeTempDir(), "source-tarball");
		mkdirSync(plain, { recursive: true });

		const at = checkout(plain);
		expect(at.root).toBe(plain);
		expect(at.linked).toBe(false);
		expect(identifier(at)).toBe("software.everydaythings.citadel.dev");
	});

	it("distinguishes a main git repo from a linked git worktree", () => {
		const base = makeTempDir();
		const mainRepo = path.join(base, "citadel");
		const worktree = path.join(base, "wt-feature");
		mkdirSync(mainRepo, { recursive: true });
		execFileSync("git", ["init", "-q"], { cwd: mainRepo });
		execFileSync("git", ["config", "user.email", "test@example.com"], {
			cwd: mainRepo,
		});
		execFileSync("git", ["config", "user.name", "Test"], { cwd: mainRepo });
		writeFileSync(path.join(mainRepo, "README.md"), "hi\n");
		execFileSync("git", ["add", "README.md"], { cwd: mainRepo });
		execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: mainRepo });
		execFileSync("git", ["worktree", "add", "-q", "-b", "feat", worktree], {
			cwd: mainRepo,
		});

		const mainCheckout = checkout(mainRepo);
		expect(mainCheckout.linked).toBe(false);

		const linkedCheckout = checkout(worktree);
		expect(linkedCheckout.root).toBe(worktree);
		expect(linkedCheckout.linked).toBe(true);
		expect(linkedCheckout.slug).toMatch(/^wt-feature-[0-9a-f]{6}$/);
	});

	it("isolates a named CITADEL_DEV_INSTANCE even on a main checkout", () => {
		const root = path.join(makeTempDir(), "citadel");
		mkdirSync(path.join(root, ".jj", "repo"), { recursive: true });

		const a = checkout(root, "Test A");
		const b = checkout(root, "Test B");
		expect(a.linked).toBe(true);
		expect(a.slug).toMatch(/^test-a-[0-9a-f]{6}$/);
		expect(identifier(a)).toBe(`software.everydaythings.citadel.dev.${a.slug}`);
		expect(a.stateDir).toBe(
			path.join(root, "target", "worktree-dev", "instances", "test-a"),
		);
		expect(b.stateDir).not.toBe(a.stateDir);
		expect(identifier(b)).not.toBe(identifier(a));
	});
});

describe("isFree", () => {
	const listenOn = (
		host: string,
	): Promise<{ port: number; close: () => Promise<void> }> =>
		new Promise((resolve, reject) => {
			const server = createServer();
			server.once("error", reject);
			server.listen({ port: 0, host }, () => {
				const { port } = server.address() as AddressInfo;
				resolve({
					port,
					close: () => new Promise<void>((done) => server.close(() => done())),
				});
			});
		});

	it("reports a port busy when another listener holds ::1 or 0.0.0.0", async () => {
		const ipv4Wildcard = await listenOn("0.0.0.0");
		try {
			expect(await isFree(ipv4Wildcard.port)).toBe(false);
		} finally {
			await ipv4Wildcard.close();
		}

		let ipv6Loopback: { port: number; close: () => Promise<void> } | null =
			null;
		try {
			ipv6Loopback = await listenOn("::1");
		} catch {
			// Host without IPv6 loopback; skip IPv6 check.
		}
		if (ipv6Loopback) {
			try {
				expect(await isFree(ipv6Loopback.port)).toBe(false);
			} finally {
				await ipv6Loopback.close();
			}
			expect(await isFree(ipv6Loopback.port)).toBe(true);
		}
	});
});

describe("findBusyPorts", () => {
	it("reports only the ports that are not free", async () => {
		const busy = await findBusyPorts(
			{ web: 1420, api: 8081, opds: 8080 },
			async (port) => port !== 8081 && port !== 8080,
		);
		expect(busy).toEqual([
			{ name: "api", port: 8081 },
			{ name: "opds", port: 8080 },
		]);
	});
});

describe("appDataDir", () => {
	const id = "software.everydaythings.citadel.dev.feat";

	it("resolves Tauri's app data directory on macOS, Linux, and Windows", () => {
		expect(appDataDir(id, "darwin", {}, "/Users/phil")).toBe(
			`/Users/phil/Library/Application Support/${id}`,
		);
		expect(appDataDir(id, "linux", {}, "/home/phil")).toBe(
			`/home/phil/.local/share/${id}`,
		);
		expect(
			appDataDir(id, "linux", { XDG_DATA_HOME: "/custom/data" }, "/home/phil"),
		).toBe(`/custom/data/${id}`);
		expect(
			appDataDir(
				id,
				"win32",
				{ APPDATA: String.raw`C:\Users\phil\AppData\Roaming` },
				String.raw`C:\Users\phil`,
			),
		).toBe(`C:\\Users\\phil\\AppData\\Roaming\\${id}`);
		expect(appDataDir(id, "win32", {}, String.raw`C:\Users\phil`)).toBe(
			`C:\\Users\\phil\\AppData\\Roaming\\${id}`,
		);
	});
});

describe("pruneWorktreeAppData", () => {
	it("removes only orphaned worktree folders and never touches main or untracked ones", () => {
		const base = makeTempDir();
		const liveCheckout = path.join(makeTempDir(), "live-wt");
		mkdirSync(liveCheckout, { recursive: true });
		const deadCheckout = path.join(base, "deleted-wt");

		const mainDir = path.join(base, "software.everydaythings.citadel.dev");
		const liveDir = path.join(
			base,
			"software.everydaythings.citadel.dev.live-wt",
		);
		const deadDir = path.join(
			base,
			"software.everydaythings.citadel.dev.dead-wt",
		);
		const untrackedDir = path.join(
			base,
			"software.everydaythings.citadel.dev.manual",
		);

		for (const dir of [mainDir, liveDir, deadDir, untrackedDir]) {
			mkdirSync(dir, { recursive: true });
		}
		writeFileSync(path.join(liveDir, ".worktree-root"), `${liveCheckout}\n`);
		writeFileSync(path.join(deadDir, ".worktree-root"), `${deadCheckout}\n`);

		const preview = pruneWorktreeAppData({ baseDir: base, dryRun: true });
		expect(preview.removed.map((e) => e.id)).toEqual([
			"software.everydaythings.citadel.dev.dead-wt",
		]);
		expect(preview.kept.map((e) => e.id)).toEqual([
			"software.everydaythings.citadel.dev.live-wt",
		]);
		expect(preview.untracked.map((e) => e.id)).toEqual([
			"software.everydaythings.citadel.dev.manual",
		]);
		expect(existsSync(deadDir)).toBe(true);

		const result = pruneWorktreeAppData({ baseDir: base });
		expect(result.removed).toHaveLength(1);
		expect(existsSync(deadDir)).toBe(false);
		expect(existsSync(mainDir)).toBe(true);
		expect(existsSync(liveDir)).toBe(true);
		expect(existsSync(untrackedDir)).toBe(true);
	});
});
