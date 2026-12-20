// Small, semantic CUA driver for repeatable dev-demo recording.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	readSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Role = string;

export interface WindowInfo {
	pid: number;
	window_id: number;
	title?: string;
	app_name?: string;
	bounds?: { x: number; y: number; width: number; height: number };
}

export interface AxElement {
	role: Role;
	label?: string;
	value?: unknown;
	element_token?: string;
	frame?: { x: number; y: number; w: number; h: number };
	actions?: string[];
	enabled?: boolean;
}

export interface Point {
	x: number;
	y: number;
}

export interface ElementMatcher {
	role?: Role;
	label?: string;
	labelContains?: string;
	nth?: number;
	timeoutMs?: number;
}

export interface WindowTarget {
	pid: number;
	window_id: number;
}

export interface AgentDisplay {
	display_id: number;
	x: number;
	y: number;
	width: number;
	height: number;
}

const CUA_BINARY = process.env.CUA_DRIVER ?? "cua-driver";

const cubicEaseInOut = (t: number): number =>
	t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

const bezierPoint = (p0: Point, p1: Point, p2: Point, t: number): Point => {
	const u = 1 - t;
	return {
		x: Math.round(u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x),
		y: Math.round(u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y),
	};
};

const arcControlPoint = (p0: Point, p2: Point): Point => {
	const dx = p2.x - p0.x;
	const dy = p2.y - p0.y;
	const dist = Math.hypot(dx, dy);
	if (dist < 4) return { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
	const arc = Math.min(24, dist * 0.08);
	const sign = dx >= 0 ? -1 : 1;
	return {
		x: (p0.x + p2.x) / 2 + (-dy / dist) * arc * sign,
		y: (p0.y + p2.y) / 2 + (dx / dist) * arc * sign,
	};
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const parseJson = <T>(raw: string, context: string): T => {
	try {
		return JSON.parse(raw) as T;
	} catch {
		throw new Error(`Could not parse cua output for ${context}:\n${raw}`);
	}
};

const labelOf = (element: AxElement): string =>
	(element.label ?? (typeof element.value === "string" ? element.value : ""))
		.replace(/\s+/g, " ")
		.trim();

export class CuaSession {
	constructor(readonly session: string) {}

	run<T = Record<string, unknown>>(
		tool: string,
		args: Record<string, unknown>,
	): T {
		const payload = { ...args, session: this.session };
		const result = spawnSync(CUA_BINARY, [tool, JSON.stringify(payload)], {
			encoding: "utf8",
			timeout: 30_000,
			maxBuffer: 64 * 1024 * 1024,
		});
		if (result.error) throw result.error;
		if (result.status !== 0) {
			throw new Error(
				`cua-driver ${tool} failed (${result.status}): ${result.stderr || result.stdout}`,
			);
		}
		return parseJson<T>(result.stdout, tool);
	}

	listWindows(pid?: number): WindowInfo[] {
		const result = this.run<{ windows?: WindowInfo[] }>(
			"list_windows",
			pid === undefined ? {} : { pid },
		);
		return result.windows ?? [];
	}

	listApps(): Array<{ pid?: number; active?: boolean; name?: string }> {
		const result = this.run<{
			apps?: Array<{ pid?: number; active?: boolean; name?: string }>;
		}>("list_apps", {});
		return result.apps ?? [];
	}

	async waitForWindow(
		options: { pid?: number; title?: string; appName?: string },
		timeoutMs = 15_000,
	): Promise<WindowInfo> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			const match = this.listWindows(options.pid).find(
				(window) =>
					(options.title === undefined || window.title === options.title) &&
					(options.appName === undefined ||
						window.app_name === options.appName),
			);
			if (match) return match;
			await sleep(150);
		}
		throw new Error(`Timed out waiting for window ${JSON.stringify(options)}`);
	}

	windowBounds(target: WindowTarget): {
		x: number;
		y: number;
		width: number;
		height: number;
	} {
		const window = this.listWindows(target.pid).find(
			(candidate) => candidate.window_id === target.window_id,
		);
		if (!window?.bounds) {
			throw new Error(
				`Window ${target.window_id} (pid ${target.pid}) has no bounds`,
			);
		}
		return window.bounds;
	}

	elements(
		target: WindowTarget,
		options: { query?: string; maxElements?: number } = {},
	): AxElement[] {
		const state = this.run<{ elements?: AxElement[] }>("get_window_state", {
			pid: target.pid,
			window_id: target.window_id,
			tree_format: "elements",
			include_screenshot: false,
			max_elements: options.maxElements ?? 500,
		});
		return state.elements ?? [];
	}

	findElement(
		target: WindowTarget,
		matcher: ElementMatcher,
		preloaded?: AxElement[],
		bounds?: { x: number; y: number; width: number; height: number },
	): { element: AxElement; center: Point } | undefined {
		const source =
			preloaded ??
			this.elements(target, {
				query: matcher.label ?? matcher.labelContains,
			});
		const matches = source.filter((element) => {
			if (matcher.role !== undefined && element.role !== matcher.role) {
				return false;
			}
			const label = labelOf(element);
			if (matcher.label !== undefined) {
				if (label.toLowerCase() !== matcher.label.toLowerCase()) return false;
			}
			if (matcher.labelContains !== undefined) {
				if (!label.toLowerCase().includes(matcher.labelContains.toLowerCase()))
					return false;
			}
			return true;
		});
		const element = matches[matcher.nth ?? 0];
		if (!element?.frame) return undefined;
		const windowBounds = bounds ?? this.windowBounds(target);
		// WKWebView reports oversized bounding boxes for some popover rows
		// (w>260, h>40) and bottom-row virtualized cards (h>300, w<=260).
		const oversizedPopoverRow =
			element.role === "AXStaticText" &&
			element.frame.w > 260 &&
			element.frame.h > 40;
		const oversizedCard =
			element.role === "AXStaticText" &&
			element.frame.w <= 260 &&
			element.frame.h > 300;
		const center = oversizedPopoverRow
			? {
					x: Math.round(element.frame.x + 48 - windowBounds.x),
					y: Math.round(element.frame.y + 14 - windowBounds.y),
				}
			: oversizedCard
				? {
						x: Math.round(
							element.frame.x + element.frame.w / 2 - windowBounds.x,
						),
						y: Math.round(element.frame.y + 120 - windowBounds.y),
					}
				: {
						x: Math.round(
							element.frame.x + element.frame.w / 2 - windowBounds.x,
						),
						y: Math.round(
							element.frame.y + element.frame.h / 2 - windowBounds.y,
						),
					};
		return { element, center };
	}

	saveDiagnostic(target: WindowTarget, prefix: string): void {
		try {
			mkdirSync(path.dirname(prefix), { recursive: true });
			const state = this.run<{ elements?: AxElement[] }>("get_window_state", {
				pid: target.pid,
				window_id: target.window_id,
				tree_format: "elements",
				include_screenshot: true,
				screenshot_out_file: `${prefix}.png`,
				max_elements: 500,
			});
			const summary = (state.elements ?? []).map((el) => ({
				role: el.role,
				label: labelOf(el),
				frame: el.frame,
			}));
			writeFileSync(
				`${prefix}.ax.json`,
				`${JSON.stringify(summary, null, 2)}\n`,
			);
		} catch {
			// Best effort diagnostic capture.
		}
	}

	async waitForElement(
		target: WindowTarget,
		matcher: ElementMatcher,
	): Promise<{ element: AxElement; center: Point }> {
		const timeoutMs = matcher.timeoutMs ?? 10_000;
		const deadline = Date.now() + timeoutMs;
		let lastError: unknown;
		let lastCount = 0;
		while (Date.now() < deadline) {
			try {
				const all = this.elements(target, { maxElements: 500 });
				lastCount = all.length;
				const found = this.findElement(target, matcher, all);
				if (found) return found;
			} catch (error) {
				lastError = error;
			}
			await sleep(180);
		}
		throw new Error(
			`Timed out waiting for ${JSON.stringify({
				role: matcher.role,
				label: matcher.label,
				labelContains: matcher.labelContains,
				nth: matcher.nth,
			})} (elements=${lastCount}, lastError=${lastError})`,
		);
	}

	async waitFor(
		description: string,
		predicate: () => boolean | Promise<boolean>,
		timeoutMs = 10_000,
	): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			try {
				if (await predicate()) return;
			} catch {
				// Retry until timeout.
			}
			await sleep(180);
		}
		throw new Error(`Timed out waiting for ${description}`);
	}

	async waitForText(
		target: WindowTarget,
		text: string,
		options: { timeoutMs?: number; includeValue?: boolean } = {},
	): Promise<AxElement> {
		const deadline = Date.now() + (options.timeoutMs ?? 10_000);
		while (Date.now() < deadline) {
			try {
				const element = this.elements(target).find((candidate) => {
					const label = labelOf(candidate);
					return label.includes(text);
				});
				if (element) return element;
			} catch {
				// Keep polling.
			}
			await sleep(180);
		}
		throw new Error(`Timed out waiting for text "${text}"`);
	}

	private lastCursor?: Point;

	smoothMoveWindow(target: WindowTarget, point: Point, steps = 10): void {
		const bounds = this.windowBounds(target);
		const dest: Point = {
			x: Math.round(bounds.x + point.x),
			y: Math.round(bounds.y + point.y),
		};
		if (!this.lastCursor) {
			try {
				const pos = this.run<{ x?: number; y?: number }>(
					"get_cursor_position",
					{},
				);
				if (pos.x !== undefined && pos.y !== undefined) {
					this.lastCursor = { x: Math.round(pos.x), y: Math.round(pos.y) };
				}
			} catch {
				// Start from dest if current position is unavailable.
			}
		}
		const start = this.lastCursor ?? dest;
		const dist = Math.hypot(dest.x - start.x, dest.y - start.y);
		if (dist < 6) {
			this.lastCursor = dest;
			return;
		}
		const ctrl = arcControlPoint(start, dest);
		const moveSteps = Math.max(4, Math.min(steps, Math.round(dist / 35)));
		for (let i = 1; i <= moveSteps; i++) {
			const pt = bezierPoint(start, ctrl, dest, cubicEaseInOut(i / moveSteps));
			this.run("move_cursor", {
				scope: "desktop",
				delivery_mode: "foreground",
				x: pt.x,
				y: pt.y,
			});
		}
		this.lastCursor = dest;
	}

	clickAt(
		target: WindowTarget,
		point: Point,
		options: { modifier?: string[]; count?: number; smooth?: boolean } = {},
	): void {
		this.lastCursor = point;
		// Pixel clicks need a fresh screenshot frame for this window.
		this.run("get_window_state", {
			pid: target.pid,
			window_id: target.window_id,
			include_accessibility_tree: false,
			screenshot_out_file: `/tmp/citadel-frame-${target.window_id}.png`,
		});
		this.run("click", {
			target: { kind: "window", ...target },
			x: point.x,
			y: point.y,
			delivery_mode: "foreground",
			...(options.modifier ? { modifier: options.modifier } : {}),
			...(options.count && options.count !== 1 ? { count: options.count } : {}),
		});
	}

	async clickElement(
		target: WindowTarget,
		matcher: ElementMatcher,
		options: {
			modifier?: string[];
			count?: number;
			pauseAfterMs?: number;
		} = {},
	): Promise<{ element: AxElement; center: Point }> {
		const found = await this.waitForElement(target, matcher);
		console.log(
			`[click] ${found.element.role} "${labelOf(found.element)}" frame=${JSON.stringify(found.element.frame)} center=(${found.center.x},${found.center.y})`,
		);
		this.clickAt(target, found.center, {
			modifier: options.modifier,
			count: options.count,
		});
		if (options.pauseAfterMs) await sleep(options.pauseAfterMs);
		return found;
	}

	pressKey(target: WindowTarget, key: string, modifiers?: string[]): void {
		this.run("press_key", {
			target: { kind: "window", ...target },
			key,
			delivery_mode: "foreground",
			...(modifiers ? { modifiers } : {}),
		});
	}

	async typeInto(
		target: WindowTarget,
		field: ElementMatcher,
		text: string,
		delayMs = 35,
	): Promise<void> {
		const { center } = await this.waitForElement(target, field);
		this.clickAt(target, center);
		await sleep(180);
		this.pressKey(target, "a", ["cmd"]);
		await sleep(120);
		this.run("type_text", {
			target: { kind: "window", ...target },
			text,
			delay_ms: delayMs,
			delivery_mode: "foreground",
		});
	}

	async scroll(
		target: WindowTarget,
		point: Point,
		direction: "up" | "down" | "left" | "right",
		amount: number,
	): Promise<void> {
		this.run("scroll", {
			target: { kind: "window", ...target },
			x: point.x,
			y: point.y,
			direction,
			amount,
			delivery_mode: "foreground",
		});
	}

	async drag(
		target: WindowTarget,
		from: Point,
		to: Point,
		options: { durationMs?: number; steps?: number } = {},
	): Promise<void> {
		this.run("drag", {
			target: { kind: "window", ...target },
			from_x: from.x,
			from_y: from.y,
			to_x: to.x,
			to_y: to.y,
			duration_ms: options.durationMs ?? 3000,
			steps: options.steps ?? 70,
			delivery_mode: "foreground",
		});
		this.lastCursor = to;
	}

	dragScreen(from: Point, to: Point, durationMs = 700, steps = 28): void {
		this.run("drag", {
			scope: "desktop",
			delivery_mode: "foreground",
			from_x: from.x,
			from_y: from.y,
			to_x: to.x,
			to_y: to.y,
			duration_ms: durationMs,
			steps,
		});
		this.lastCursor = to;
	}

	setValue(target: WindowTarget, elementToken: string, value: string): void {
		this.run("set_value", {
			pid: target.pid,
			element_token: elementToken,
			value,
		});
	}

	async bringToFront(target: WindowTarget): Promise<void> {
		const result = this.run<{
			status?: string;
			observed?: { workspace_frontmost_pid?: number };
		}>("bring_to_front", {
			pid: target.pid,
			window_id: target.window_id,
		});
		if (
			result.status !== "activated" &&
			result.observed?.workspace_frontmost_pid !== target.pid
		) {
			throw new Error(
				`Could not activate pid ${target.pid}: ${JSON.stringify(result)}`,
			);
		}
		await sleep(250);
	}

	async createAgentDisplay(
		width: number,
		height: number,
		name: string,
	): Promise<AgentDisplay> {
		const result = this.run<{
			display_id?: number;
			x?: number;
			y?: number;
			width?: number;
			height?: number;
		}>("agent_display", { action: "create", width, height, name });
		if (
			result.display_id === undefined ||
			result.width === undefined ||
			result.height === undefined
		) {
			throw new Error("agent_display create returned no display");
		}
		return {
			display_id: result.display_id,
			x: result.x ?? 0,
			y: result.y ?? 0,
			width: result.width,
			height: result.height,
		};
	}

	removeAgentDisplay(displayId: number): void {
		try {
			this.run("agent_display", { action: "remove", display_id: displayId });
		} catch {
			// Display may already be gone with its session.
		}
	}

	endSession(): void {
		try {
			this.run("end_session", {});
		} catch {
			// Best effort cleanup.
		}
	}

	hideAgentCursorOverlay(): void {
		const badge = this.run("set_agent_cursor_badge", {
			show_session_label: false,
		});
		const enabled = this.run("set_agent_cursor_enabled", { enabled: false });
		console.log(
			`[cursor] badge=${JSON.stringify(badge)} enabled=${JSON.stringify(enabled)}`,
		);
	}

	async moveWindowToDisplay(
		target: WindowTarget,
		display: AgentDisplay,
		size: { width: number; height: number } = {
			width: 1280,
			height: 800,
		},
	): Promise<void> {
		const x = Math.round(display.x + (display.width - size.width) / 2);
		const y = Math.round(display.y + (display.height - size.height) / 2);
		this.run("set_window_frame", {
			pid: target.pid,
			window_id: target.window_id,
			x,
			y,
			width: size.width,
			height: size.height,
		});
	}

	async findGoToSheet(
		pid: number,
		excludeWindowIds: readonly number[],
		timeoutMs = 4000,
	): Promise<{ windowId: number; elementToken: string }> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			for (const window of this.listWindows(pid)) {
				if (excludeWindowIds.includes(window.window_id)) continue;
				try {
					const elements = this.elements(
						{ pid, window_id: window.window_id },
						{ query: "PathTextField", maxElements: 20 },
					);
					const field = elements.find(
						(element) =>
							element.role === "AXTextField" && element.element_token,
					);
					if (field?.element_token) {
						return {
							windowId: window.window_id,
							elementToken: field.element_token,
						};
					}
				} catch {
					// Not the GoTo sheet.
				}
			}
			await sleep(150);
		}
		throw new Error("Go-to-folder sheet not found");
	}
}

export class ProgressReporter {
	constructor(private readonly file = "/tmp/citadel-rec-indicator.json") {}

	update(options: {
		stage: string;
		detail: string;
		progress: number;
		recording?: boolean;
		title?: string;
	}): void {
		mkdirSync(path.dirname(this.file), { recursive: true });
		const temp = `${this.file}.tmp`;
		writeFileSync(
			temp,
			`${JSON.stringify(
				{
					title: options.title ?? "Citadel demo",
					stage: options.stage,
					detail: options.detail,
					progress: Math.max(0, Math.min(100, options.progress)),
					recording: options.recording ?? false,
				},
				null,
				2,
			)}\n`,
		);
		renameSync(temp, this.file);
	}

	/** Stop the desktop tracker and remove its state once a run is over. */
	cleanup(): void {
		const pidFile = "/tmp/citadel-rec-indicator.pid";
		try {
			const pid = Number(readFileSync(pidFile, "utf8").trim());
			if (Number.isInteger(pid) && pid > 0) process.kill(pid, "SIGTERM");
		} catch {
			// Tracker is not running.
		}
		rmSync(pidFile, { force: true });
		rmSync(this.file, { force: true });
	}
}

const pngSize = (
	file: string,
): { width: number; height: number } | undefined => {
	try {
		const buffer = Buffer.alloc(24);
		const fd = openSync(file, "r");
		try {
			readSync(fd, buffer, 0, 24, 0);
		} finally {
			closeSync(fd);
		}
		if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
			return undefined;
		}
		return {
			width: buffer.readUInt32BE(16),
			height: buffer.readUInt32BE(20),
		};
	} catch {
		return undefined;
	}
};

/** Finds the `screencapture -D` index whose image matches this agent display. */
export function findCaptureDisplayIndex(display: AgentDisplay): number {
	const probe = path.join("/tmp", `citadel-display-probe-${process.pid}.png`);
	try {
		for (let index = 1; index <= 5; index++) {
			rmSync(probe, { force: true });
			const result = spawnSync(
				"/usr/sbin/screencapture",
				["-x", "-D", String(index), probe],
				{ stdio: "ignore" },
			);
			if (result.status !== 0) continue;
			const size = pngSize(probe);
			if (size?.width === display.width && size.height === display.height) {
				return index;
			}
		}
	} finally {
		rmSync(probe, { force: true });
	}
	throw new Error(
		`No capture display matched agent display ${display.width}x${display.height}`,
	);
}

export interface RecordingEvent {
	atMs: number;
	event: string;
	detail?: string;
	x?: number;
	y?: number;
}

const TOOLKIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCK_RECORD_SRC = path.join(TOOLKIT_DIR, "sck-record.swift");
const SCK_RECORD_BIN = path.resolve(
	TOOLKIT_DIR,
	"..",
	"..",
	"target",
	"demo",
	"sck-record",
);

const ensureSckRecorder = (): string => {
	if (!existsSync(SCK_RECORD_BIN)) {
		mkdirSync(path.dirname(SCK_RECORD_BIN), { recursive: true });
		const build = spawnSync(
			"swiftc",
			["-O", SCK_RECORD_SRC, "-o", SCK_RECORD_BIN],
			{ stdio: "inherit" },
		);
		if (build.status !== 0) {
			throw new Error(`Failed to compile ${SCK_RECORD_SRC}`);
		}
	}
	return SCK_RECORD_BIN;
};

export class DisplayRecorder {
	private child?: ChildProcess;
	private startedAt = 0;
	readonly timeline: RecordingEvent[] = [];

	constructor(
		readonly displayId: number,
		readonly outputPath: string,
	) {}

	mark(event: string, detail?: string, point?: Point): void {
		this.timeline.push({
			atMs: Date.now() - this.startedAt,
			event,
			...(detail !== undefined ? { detail } : {}),
			...(point !== undefined
				? { x: Math.round(point.x), y: Math.round(point.y) }
				: {}),
		});
	}

	async start(): Promise<void> {
		mkdirSync(path.dirname(this.outputPath), { recursive: true });
		rmSync(this.outputPath, { force: true });
		const bin = ensureSckRecorder();
		this.child = spawn(bin, [String(this.displayId), this.outputPath, "60"], {
			stdio: ["ignore", "pipe", "pipe"],
			detached: false,
		});
		const child = this.child;
		await new Promise<void>((resolve, reject) => {
			let stderr = "";
			const timeout = setTimeout(() => {
				reject(new Error(`sck-record timed out starting: ${stderr}`));
			}, 10_000);
			child.stdout?.on("data", (chunk: Buffer) => {
				if (chunk.toString("utf8").includes("capturing display")) {
					clearTimeout(timeout);
					resolve();
				}
			});
			child.stderr?.on("data", (chunk: Buffer) => {
				stderr += chunk.toString("utf8");
			});
			child.once("exit", (code) => {
				clearTimeout(timeout);
				reject(new Error(`sck-record exited early (${code}): ${stderr}`));
			});
		});
		this.startedAt = Date.now();
		this.timeline.length = 0;
	}

	async stop(): Promise<void> {
		const child = this.child;
		if (!child) return;
		this.child = undefined;
		if (child.exitCode !== null) return;
		const exited = new Promise<void>((resolve) => {
			child.once("exit", () => resolve());
		});
		child.kill("SIGINT");
		await Promise.race([
			exited,
			sleep(4000).then(() => {
				try {
					child.kill("SIGKILL");
				} catch {
					// Already gone.
				}
			}),
		]);
		await exited;
		writeFileSync(
			`${this.outputPath}.timeline.json`,
			`${JSON.stringify(this.timeline, null, 2)}\n`,
		);
	}
}

export interface ScenarioProcess {
	pid: number;
	logPath: string;
	stop: () => Promise<void>;
}

const readLog = (file: string): string => {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return "";
	}
};

export async function launchScenario(options: {
	repoRoot: string;
	scenario: string;
	theme: "light" | "dark" | "auto";
	logPath: string;
	environment?: NodeJS.ProcessEnv;
	timeoutMs?: number;
}): Promise<ScenarioProcess> {
	mkdirSync(path.dirname(options.logPath), { recursive: true });
	const fd = openSync(options.logPath, "w");
	const child = spawn(
		"bun",
		[
			path.join(options.repoRoot, "tools", "dev", "scenario.ts"),
			options.scenario,
			"--reset",
			"--theme",
			options.theme,
		],
		{
			cwd: options.repoRoot,
			detached: true,
			stdio: ["ignore", fd, fd],
			env: { ...process.env, ...options.environment },
		},
	);
	closeSync(fd);
	const childPid = child.pid;
	const stop = async () => {
		if (child.exitCode !== null || childPid === undefined) return;
		try {
			process.kill(-childPid, "SIGTERM");
		} catch {
			// Already gone.
		}
		await Promise.race([
			new Promise<void>((resolve) => child.once("exit", () => resolve())),
			sleep(3000).then(() => {
				try {
					process.kill(-childPid, "SIGKILL");
				} catch {
					// Already gone.
				}
			}),
		]);
	};
	const deadline = Date.now() + (options.timeoutMs ?? 120_000);
	while (Date.now() < deadline) {
		if (readLog(options.logPath).includes("[webdriver] listening on port")) {
			return { pid: child.pid ?? 0, logPath: options.logPath, stop };
		}
		if (child.exitCode !== null) {
			throw new Error(
				`Scenario exited early (${child.exitCode}). See ${options.logPath}`,
			);
		}
		await sleep(300);
	}
	await stop();
	throw new Error(
		`Timed out waiting for scenario webdriver. See ${options.logPath}`,
	);
}

/** Clears shared WKWebView localStorage and reloads before a clean take. */
export async function resetWebViewUiState(logPath: string): Promise<void> {
	const log = readFileSync(logPath, "utf8");
	const port = /\[webdriver\] listening on port (\d+)/.exec(log)?.[1];
	if (!port) throw new Error(`Webdriver port not found in ${logPath}`);
	const execute = async (script: string): Promise<void> => {
		const response = await fetch(`http://127.0.0.1:${port}/script/execute`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ script, args: [] }),
		});
		if (!response.ok) {
			throw new Error(`webdriver script failed: ${response.status}`);
		}
	};
	await execute('localStorage.clear(); return "cleared";');
	await execute('location.reload(); return "reloading";');
	await sleep(1200);
}

export function stopExistingDevApp(scenario: string): void {
	spawnSync("pkill", ["-f", `tools/dev/scenario.ts ${scenario}`]);
	spawnSync("pkill", ["-f", "target/debug/citadel-desktop"]);
}

export { sleep };
