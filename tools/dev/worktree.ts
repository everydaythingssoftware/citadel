// Gives each linked git worktree or jj workspace its own dev ports and its own
// desktop app identity, so several checkouts can run `bun run dev` or
// `bun run dev:server` at once. The main checkout keeps the fixed defaults.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, platform } from "node:os";
import path from "node:path";

export const MAIN_DEFAULTS = { web: 1420, api: 8081, opds: 8080 } as const;
const DEV_IDENTIFIER = "software.everydaythings.citadel.dev";
const PORT_SPAN = 400;
const PORT_BASES = { web: 1430, api: 18100, opds: 18600 } as const;

export type PortName = keyof typeof PORT_BASES;
export type Ports = Record<PortName, number>;

export interface Checkout {
	root: string;
	primaryRoot: string;
	linked: boolean;
	slug: string;
	stateDir: string;
	stateFile: string;
}

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	}).trim();

const findJjRoot = (cwd: string): string | undefined => {
	let dir = path.resolve(cwd);
	for (;;) {
		if (existsSync(path.join(dir, ".jj"))) return dir;
		const parent = path.dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
};

/** Secondary jj workspaces store `.jj/repo` as a pointer file to the primary repo. */
const isJjSecondaryWorkspace = (root: string): boolean => {
	try {
		return statSync(path.join(root, ".jj", "repo")).isFile();
	} catch {
		return false;
	}
};

const slugify = (name: string): string =>
	name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 40) || "worktree";

const shortHash = (value: string): string =>
	createHash("sha256").update(value).digest("hex").slice(0, 6);

const uniqueSlug = (name: string, key: string): string => {
	const base = slugify(name).slice(0, 33).replace(/-$/, "") || "worktree";
	return `${base}-${shortHash(key)}`;
};

const jjPrimaryRoot = (jjRoot: string): string => {
	try {
		const target = readFileSync(
			path.join(jjRoot, ".jj", "repo"),
			"utf8",
		).trim();
		const repoDir = path.resolve(jjRoot, ".jj", target);
		// `<primary>/.jj/repo` -> `<primary>`
		return path.dirname(path.dirname(repoDir));
	} catch {
		return jjRoot;
	}
};

const locateCheckout = (
	cwd: string,
): { root: string; primaryRoot: string; linked: boolean } => {
	const jjRoot = findJjRoot(cwd);
	if (jjRoot !== undefined && isJjSecondaryWorkspace(jjRoot)) {
		return {
			root: jjRoot,
			primaryRoot: jjPrimaryRoot(jjRoot),
			linked: true,
		};
	}
	try {
		const root = git(cwd, "rev-parse", "--show-toplevel");
		const gitDir = path.resolve(root, git(root, "rev-parse", "--git-dir"));
		const commonDir = path.resolve(
			root,
			git(root, "rev-parse", "--git-common-dir"),
		);
		const linked = gitDir !== commonDir;
		const primaryRoot = linked ? path.dirname(commonDir) : root;
		return { root, primaryRoot, linked };
	} catch {
		const fallback = jjRoot ?? path.resolve(cwd);
		return { root: fallback, primaryRoot: fallback, linked: false };
	}
};

export function checkout(
	cwd: string = process.cwd(),
	instance: string | undefined = process.env.CITADEL_DEV_INSTANCE,
): Checkout {
	const located = locateCheckout(cwd);
	const customInstance = instance?.trim();
	if (customInstance) {
		const dirSlug = slugify(customInstance);
		const stateDir = path.join(
			located.root,
			"target",
			"worktree-dev",
			"instances",
			dirSlug,
		);
		return {
			root: located.root,
			primaryRoot: located.primaryRoot,
			linked: true,
			slug: uniqueSlug(customInstance, stateDir),
			stateDir,
			stateFile: path.join(stateDir, "ports.json"),
		};
	}
	const stateDir = path.join(located.root, "target", "worktree-dev");
	const baseName = path.basename(located.root);
	return {
		root: located.root,
		primaryRoot: located.primaryRoot,
		linked: located.linked,
		slug: located.linked ? uniqueSlug(baseName, stateDir) : slugify(baseName),
		stateDir,
		stateFile: path.join(stateDir, "ports.json"),
	};
}

const canBind = (port: number, host: string): Promise<boolean> =>
	new Promise((resolve) => {
		const server = createServer();
		server.once("error", (error: NodeJS.ErrnoException) => {
			resolve(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT");
		});
		server.listen({ port, host, exclusive: true }, () =>
			server.close(() => resolve(true)),
		);
	});

/**
 * Checks IPv4 and IPv6 loopback and wildcard addresses. On macOS, binding only
 * 127.0.0.1 succeeds even when another process is listening on ::1, 0.0.0.0, or ::.
 */
export const isFree = async (port: number): Promise<boolean> => {
	for (const host of ["127.0.0.1", "::1", "0.0.0.0", "::"]) {
		if (!(await canBind(port, host))) return false;
	}
	return true;
};

/** Returns any ports from `chosen` that are already bound on this machine. */
export const findBusyPorts = async (
	chosen: Ports,
	checkFree: (port: number) => Promise<boolean> = isFree,
): Promise<Array<{ name: PortName; port: number }>> => {
	const busy: Array<{ name: PortName; port: number }> = [];
	for (const name of ["web", "api", "opds"] as const) {
		if (!(await checkFree(chosen[name]))) {
			busy.push({ name, port: chosen[name] });
		}
	}
	return busy;
};

const offset = (root: string): number =>
	createHash("sha256").update(root).digest().readUInt32BE(0) % PORT_SPAN;

const readStored = (file: string): Partial<Ports> => {
	try {
		return JSON.parse(readFileSync(file, "utf8")) as Partial<Ports>;
	} catch {
		return {};
	}
};

/**
 * Ports for this checkout. A linked worktree starts from a spot derived from
 * its path and remembers what it picked, so its URLs stay the same between
 * runs; a busy remembered port is replaced by the next free one.
 */
export async function ports(at: Checkout = checkout()): Promise<Ports> {
	if (!at.linked) return { ...MAIN_DEFAULTS };
	const stored = readStored(at.stateFile);
	const taken = new Set<number>();
	const pick = async (name: PortName): Promise<number> => {
		const remembered = stored[name];
		if (remembered !== undefined && (await isFree(remembered))) {
			taken.add(remembered);
			return remembered;
		}
		const start = offset(at.stateDir);
		for (let step = 0; step < PORT_SPAN; step++) {
			const port = PORT_BASES[name] + ((start + step) % PORT_SPAN);
			if (!taken.has(port) && (await isFree(port))) {
				taken.add(port);
				return port;
			}
		}
		throw new Error(
			`No free ${name} port between ${PORT_BASES[name]} and ${PORT_BASES[name] + PORT_SPAN}`,
		);
	};
	const chosen = {
		web: await pick("web"),
		api: await pick("api"),
		opds: await pick("opds"),
	};
	mkdirSync(path.dirname(at.stateFile), { recursive: true });
	writeFileSync(at.stateFile, `${JSON.stringify(chosen, null, 2)}\n`);
	return chosen;
}

/** The ports a checkout last picked, without probing; for reporting. */
export function rememberedPorts(at: Checkout = checkout()): Ports | undefined {
	if (!at.linked) return { ...MAIN_DEFAULTS };
	const stored = readStored(at.stateFile);
	return stored.web && stored.api && stored.opds
		? { web: stored.web, api: stored.api, opds: stored.opds }
		: undefined;
}

export const identifier = (at: Checkout): string =>
	at.linked ? `${DEV_IDENTIFIER}.${at.slug}` : DEV_IDENTIFIER;

const WORKTREE_MARKER = ".worktree-root";

/** Parent directory holding Tauri's per-identifier `app_data_dir` folders. */
export const appDataBaseDir = (
	os: NodeJS.Platform = platform(),
	env: NodeJS.ProcessEnv = process.env,
	home: string = homedir(),
): string | undefined => {
	const pathApi = os === "win32" ? path.win32 : path.posix;
	if (os === "darwin") {
		return pathApi.join(home, "Library", "Application Support");
	}
	if (os === "win32") {
		return env.APPDATA || pathApi.join(home, "AppData", "Roaming");
	}
	if (os === "linux") {
		return env.XDG_DATA_HOME || pathApi.join(home, ".local", "share");
	}
	return undefined;
};

/** Tauri's `app_data_dir` for `id`, matching `tauri-plugin-store` on each OS. */
export const appDataDir = (
	id: string,
	os: NodeJS.Platform = platform(),
	env: NodeJS.ProcessEnv = process.env,
	home: string = homedir(),
): string | undefined => {
	const base = appDataBaseDir(os, env, home);
	if (!base) return undefined;
	const pathApi = os === "win32" ? path.win32 : path.posix;
	return pathApi.join(base, id);
};

/** Records which checkout owns a worktree app-data dir so `dev:prune` can spot orphans. */
export function markAppDataOwner(at: Checkout): string | undefined {
	if (!at.linked) return undefined;
	const target = appDataDir(identifier(at));
	if (!target) return undefined;
	mkdirSync(target, { recursive: true });
	const marker = path.join(target, WORKTREE_MARKER);
	writeFileSync(marker, `${at.root}\n`);
	return marker;
}

export interface AppDataEntry {
	id: string;
	dir: string;
	ownerRoot: string | null;
	orphaned: boolean;
}

/** Lists worktree/instance dev app-data folders (never the main dev build's). */
export function inspectWorktreeAppData(
	baseDir: string | undefined = appDataBaseDir(),
): AppDataEntry[] {
	if (!baseDir || !existsSync(baseDir)) return [];
	const prefix = `${DEV_IDENTIFIER}.`;
	return readdirSync(baseDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((entry) => {
			const dir = path.join(baseDir, entry.name);
			const marker = path.join(dir, WORKTREE_MARKER);
			let ownerRoot: string | null = null;
			try {
				ownerRoot = readFileSync(marker, "utf8").trim() || null;
			} catch {
				ownerRoot = null;
			}
			const orphaned = ownerRoot !== null && !existsSync(ownerRoot);
			return { id: entry.name, dir, ownerRoot, orphaned };
		});
}

/** Removes app-data folders whose recorded worktree root no longer exists. */
export function pruneWorktreeAppData(
	options: { baseDir?: string; dryRun?: boolean } = {},
): {
	removed: AppDataEntry[];
	kept: AppDataEntry[];
	untracked: AppDataEntry[];
} {
	const entries = inspectWorktreeAppData(options.baseDir);
	const removed: AppDataEntry[] = [];
	const kept: AppDataEntry[] = [];
	const untracked: AppDataEntry[] = [];
	for (const entry of entries) {
		if (entry.ownerRoot === null) {
			untracked.push(entry);
		} else if (entry.orphaned) {
			if (!options.dryRun) rmSync(entry.dir, { recursive: true, force: true });
			removed.push(entry);
		} else {
			kept.push(entry);
		}
	}
	return { removed, kept, untracked };
}

/**
 * Starts a worktree's desktop settings from the main dev build's, with its own
 * sharing port. When `libraryPath` is given, points the fresh worktree at that
 * sample library so Citadel imports it automatically on first launch. Existing
 * worktree settings are left alone.
 */
export function seedSettings(
	at: Checkout,
	chosen: Ports,
	options: { libraryPath?: string | null } = {},
): string | undefined {
	const source = appDataDir(DEV_IDENTIFIER);
	const target = appDataDir(identifier(at));
	if (!target) return undefined;
	const targetFile = path.join(target, "settings.json");
	const targetDb = path.join(target, "citadel.db");
	if (existsSync(targetFile) || existsSync(targetDb)) return undefined;
	const sourceFile = source ? path.join(source, "settings.json") : undefined;
	const hasSource = sourceFile !== undefined && existsSync(sourceFile);
	if (!hasSource && !options.libraryPath) return undefined;
	const settings = hasSource
		? (JSON.parse(readFileSync(sourceFile, "utf8")) as Record<string, unknown>)
		: {};
	const sharing = (settings.sharing ?? {}) as Record<string, unknown>;
	settings.sharing = { ...sharing, port: chosen.opds };
	if (options.libraryPath) {
		const absolutePath = path.resolve(options.libraryPath);
		const id = "dev-sample";
		settings.libraryPaths = [
			{
				id,
				displayName: path.basename(absolutePath),
				absolutePath,
			},
		];
		settings.activeLibraryId = id;
	}
	mkdirSync(target, { recursive: true });
	writeFileSync(targetFile, `${JSON.stringify(settings, null, 2)}\n`);
	return targetFile;
}

/** A Tauri config layered over `tauri.dev.conf.json` for this worktree. */
export function tauriOverlay(at: Checkout, chosen: Ports): string {
	const base = JSON.parse(
		readFileSync(
			path.join(at.root, "src-tauri", "tauri.dev.conf.json"),
			"utf8",
		),
	) as {
		productName: string;
		app: { windows: Array<Record<string, unknown>> };
	};
	const name = `${base.productName} (${at.slug})`;
	const overlay = {
		...base,
		productName: name,
		identifier: identifier(at),
		build: { devUrl: `http://localhost:${chosen.web}` },
		app: {
			...base.app,
			windows: base.app.windows.map((w) => ({ ...w, title: name })),
		},
	};
	const file = path.join(at.stateDir, "tauri.conf.json");
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(overlay, null, 2)}\n`);
	return file;
}
