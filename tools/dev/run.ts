// `bun run dev` and `bun run dev:server`, with per-worktree ports.
//   app     desktop app (Tauri + Vite)
//   server  citadel-server built from this checkout, plus Vite proxying /api to it
//   ports   print this checkout's ports
//   prune   remove orphaned worktree dev app-data folders (--dry-run to preview)
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import path from "node:path";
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

let stopping = false;
const children: ChildProcess[] = [];
const run = (
	command: string,
	args: string[],
	env: Record<string, string>,
): ChildProcess => {
	const child = spawn(command, args, {
		cwd: at.root,
		stdio: "inherit",
		env: { ...process.env, ...env },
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

const web = { CITADEL_DEV_PORT: String(chosen.web) };
const bun = process.execPath;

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
	const config = at.linked
		? tauriOverlay(at, chosen)
		: "src-tauri/tauri.dev.conf.json";
	const seeded = at.linked ? seedSettings(at, chosen) : undefined;
	if (at.linked) markAppDataOwner(at);
	console.log(
		`[worktree-dev] ${label}: web http://localhost:${chosen.web}, app ${identifier(at)}`,
	);
	if (seeded)
		console.log(`[worktree-dev] copied the main dev settings to ${seeded}`);
	run(bun, ["x", "tauri", "dev", "--config", config], web);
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
	const api = `http://localhost:${chosen.api}`;
	const state = path.join(at.stateDir, "server-state");
	console.log(
		`[worktree-dev] ${label}: web http://localhost:${chosen.web}, api ${api}, opds ${chosen.opds}, state ${state}`,
	);
	run("cargo", ["run", "-p", "citadel-server"], {
		CITADEL_LISTEN: `127.0.0.1:${chosen.api}`,
		CITADEL_OPDS_PORT: String(chosen.opds),
		CITADEL_STATE_DIRECTORY: state,
	});
	run(bun, ["x", "vite", "dev", ...process.argv.slice(3)], {
		...web,
		CITADEL_API_URL: api,
	});
} else {
	console.error(`Unknown mode ${mode}; use app, server, ports or prune`);
	process.exit(2);
}
