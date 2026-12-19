// `bun run dev` and `bun run dev:server`, with per-worktree ports and seeding.
//   app     desktop app (Tauri + Vite); pass --fresh to skip auto-seeding
//   server  citadel-server + Vite proxying /api; pass --fresh to skip seeding/admin
//   ports   print this checkout's ports
//   prune   remove orphaned worktree dev app-data folders (--dry-run to preview)
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { type LocalDevConfig, loadLocalDevConfig } from "./config";
import {
	checkout,
	findBusyPorts,
	identifier,
	markAppDataOwner,
	ports,
	pruneWorktreeAppData,
	rememberedPorts,
	seedSettings,
	tauriOverlay,
} from "./worktree";

const mode = process.argv[2] ?? "app";

if (mode === "prune") {
	const dryRun = process.argv.includes("--dry-run");
	const { removed, kept, untracked } = pruneWorktreeAppData({ dryRun });
	if (removed.length === 0) {
		console.log("[worktree-dev] no orphaned worktree app-data folders found.");
	} else {
		const verb = dryRun ? "Would remove" : "Removed";
		for (const entry of removed) {
			console.log(
				`[worktree-dev] ${verb} ${entry.dir} (missing ${entry.ownerRoot})`,
			);
		}
	}
	if (untracked.length > 0) {
		console.log(
			`[worktree-dev] skipped ${untracked.length} untracked folder(s) without .worktree-root:`,
		);
		for (const entry of untracked) console.log(`  ${entry.dir}`);
	}
	if (kept.length > 0) {
		console.log(
			`[worktree-dev] kept ${kept.length} active worktree folder(s).`,
		);
	}
	process.exit(0);
}

const at = checkout();
const chosen =
	(mode === "ports" ? rememberedPorts(at) : undefined) ?? (await ports(at));
const label = process.env.CITADEL_DEV_INSTANCE?.trim()
	? `instance ${at.slug}`
	: at.linked
		? `worktree ${at.slug}`
		: "main checkout";

const terminate = (child: ChildProcess, signal: NodeJS.Signals = "SIGTERM") => {
	if (process.platform === "win32" && child.pid !== undefined) {
		spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
			stdio: "ignore",
		});
		return;
	}
	child.kill(signal);
};

const childEnv = (
	overrides: Record<string, string | undefined>,
): NodeJS.ProcessEnv => {
	const merged: NodeJS.ProcessEnv = { ...process.env, ...overrides };
	for (const [key, value] of Object.entries(overrides)) {
		if (value === undefined) delete merged[key];
	}
	return merged;
};

let stopping = false;
const children: ChildProcess[] = [];
const run = (
	command: string,
	args: string[],
	env: Record<string, string | undefined>,
): ChildProcess => {
	const child = spawn(command, args, {
		cwd: at.root,
		stdio: "inherit",
		env: childEnv(env),
	});
	children.push(child);
	child.on("exit", (code) => {
		for (const other of children) if (other !== child) terminate(other);
		process.exit(stopping ? 0 : (code ?? 1));
	});
	return child;
};
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		stopping = true;
		for (const child of children) terminate(child, signal);
	});
}

const extraArgs = process.argv.slice(3);
const fresh =
	extraArgs.includes("--fresh") || process.env.CITADEL_DEV_FRESH === "1";
const passthroughArgs = extraArgs.filter((arg) => arg !== "--fresh");

const web = { CITADEL_DEV_PORT: String(chosen.web) };
const bun = process.execPath;

const runChecked = (
	command: string,
	args: string[],
	options: { env?: Record<string, string | undefined>; input?: string } = {},
) => {
	const result = spawnSync(command, args, {
		cwd: at.root,
		stdio:
			options.input !== undefined ? ["pipe", "inherit", "inherit"] : "inherit",
		input: options.input,
		env: childEnv(options.env ?? {}),
	});
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
};

/** Ensures the worktree's sample library & loose sample books exist. */
const ensureFixtures = (
	config: LocalDevConfig,
): { libraryPath: string; sampleBooksDir: string } => {
	const libraryPath = config.libraryPath ?? path.join(at.stateDir, "library");
	if (
		!config.libraryPath &&
		!existsSync(path.join(libraryPath, "metadata.db"))
	) {
		runChecked(bun, [
			path.join(at.root, "tools", "fixtures", "library.ts"),
			"--size",
			config.preset,
			"--output",
			libraryPath,
		]);
	}
	const sampleBooksDir = path.join(at.stateDir, "sample-books");
	if (!existsSync(sampleBooksDir)) {
		runChecked(bun, [
			path.join(at.root, "tools", "fixtures", "books.ts"),
			"--output",
			sampleBooksDir,
			"--library",
			libraryPath,
		]);
	}
	return { libraryPath, sampleBooksDir };
};

if (mode === "ports") {
	console.log(
		JSON.stringify(
			{ checkout: label, identifier: identifier(at), ...chosen },
			null,
			2,
		),
	);
	process.exit(0);
} else if (mode === "app") {
	const config = loadLocalDevConfig([at.root, at.primaryRoot]);
	const shouldSeed = at.linked && config.autoSeed && !fresh;
	const fixtures = shouldSeed ? ensureFixtures(config) : undefined;
	const tauriConfig = at.linked
		? tauriOverlay(at, chosen)
		: "src-tauri/tauri.dev.conf.json";
	const seeded =
		at.linked && !fresh
			? seedSettings(at, chosen, { libraryPath: fixtures?.libraryPath })
			: undefined;
	if (at.linked) markAppDataOwner(at);
	console.log(
		`[worktree-dev] ${label}: web http://localhost:${chosen.web}, app ${identifier(at)}`,
	);
	if (fixtures) {
		console.log(`[worktree-dev] library: ${fixtures.libraryPath}`);
		console.log(
			`[worktree-dev] sample books to add: ${fixtures.sampleBooksDir}`,
		);
	}
	if (seeded) console.log(`[worktree-dev] seeded settings at ${seeded}`);
	const fakeOverride = process.env.CITADEL_FAKE_HARDCOVER;
	const fakeHardcover =
		shouldSeed &&
		(fakeOverride !== undefined
			? !["0", "false", "off"].includes(fakeOverride.toLowerCase())
			: config.fakeHardcover);
	const appEnv: Record<string, string | undefined> = {
		...web,
		CITADEL_DEV_FAKE_HARDCOVER: fakeHardcover ? "1" : undefined,
		CITADEL_DEV_LIBRARY_PATH: fakeHardcover ? fixtures?.libraryPath : undefined,
	};
	if (fakeHardcover) {
		console.log("[worktree-dev] fake Hardcover is on for the sample library");
	}
	run(bun, ["x", "tauri", "dev", "--config", tauriConfig], appEnv);
} else if (mode === "server") {
	if (!at.linked) {
		const busy = await findBusyPorts(chosen);
		if (busy.length > 0) {
			const list = busy.map(({ name, port }) => `${name} (${port})`).join(", ");
			console.error(
				`[worktree-dev] cannot start dev:server on main checkout: port(s) already in use: ${list}.`,
			);
			console.error(
				"[worktree-dev] stop the conflicting process (e.g. Docker/OrbStack or another dev server), or run with CITADEL_DEV_INSTANCE=<name> bun run dev:server.",
			);
			process.exit(1);
		}
	}
	const config = loadLocalDevConfig([at.root, at.primaryRoot]);
	const api = `http://localhost:${chosen.api}`;
	const state = path.join(at.stateDir, "server-state");
	const shouldSeed = at.linked && config.autoSeed && !fresh;
	const fixtures = shouldSeed ? ensureFixtures(config) : undefined;
	const serverEnv: Record<string, string | undefined> = {
		CITADEL_LISTEN: `127.0.0.1:${chosen.api}`,
		CITADEL_OPDS_PORT: String(chosen.opds),
		CITADEL_STATE_DIRECTORY: state,
		// citadel-server warns on unknown CITADEL_* env vars.
		CITADEL_DEV_INSTANCE: undefined,
		CITADEL_DEV_PORT: undefined,
		CITADEL_DEV_FRESH: undefined,
	};
	if (fixtures && !existsSync(path.join(state, "citadel.db"))) {
		runChecked(
			"cargo",
			[
				"run",
				"-p",
				"citadel-server",
				"--",
				"libraries",
				"add",
				fixtures.libraryPath,
			],
			{ env: serverEnv },
		);
		runChecked(
			"cargo",
			[
				"run",
				"-p",
				"citadel-server",
				"--",
				"users",
				"add",
				config.serverAdmin.username,
				"--admin",
				"--password-stdin",
			],
			{ env: serverEnv, input: `${config.serverAdmin.password}\n` },
		);
		console.log(
			`[worktree-dev] dev admin ready: ${config.serverAdmin.username} / ${config.serverAdmin.password}`,
		);
	}
	console.log(
		`[worktree-dev] ${label}: web http://localhost:${chosen.web}, api ${api}, opds ${chosen.opds}, state ${state}`,
	);
	if (fixtures) {
		console.log(
			`[worktree-dev] sample books to add: ${fixtures.sampleBooksDir}`,
		);
	}
	run("cargo", ["run", "-p", "citadel-server"], serverEnv);
	run(bun, ["x", "vite", "dev", ...passthroughArgs], {
		...web,
		CITADEL_API_URL: api,
	});
} else {
	console.error(`Unknown mode ${mode}; use app, server, ports or prune`);
	process.exit(2);
}
