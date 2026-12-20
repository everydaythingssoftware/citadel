// Records the Citadel "This Weekend" demo on a private CUA agent display.
//
// Usage:
//   bun tools/demo/record-hero-demo.ts --theme dark [--out ~/Movies/citadel-demo/dark.mov]
//   bun tools/demo/record-hero-demo.ts --theme light --keep-open
//
// Controls are located through the accessibility tree (role + label), not
// hardcoded coordinates. The native drag is recorded slowly and timestamped
// in the .timeline.json sidecar so it can be speed-ramped in post.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	CuaSession,
	DisplayRecorder,
	launchScenario,
	ProgressReporter,
	resetWebViewUiState,
	sleep,
	stopExistingDevApp,
	type WindowTarget,
} from "./record-toolkit";

interface Options {
	theme: "light" | "dark" | "auto";
	output: string;
	keepOpen: boolean;
}

const parseArgs = (argv: string[]): Options => {
	let theme: Options["theme"] = "light";
	let output: string | undefined;
	let keepOpen = false;
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		if (arg === "--theme") {
			const value = argv[++index];
			if (value !== "light" && value !== "dark" && value !== "auto") {
				throw new Error("--theme must be light, dark, or auto");
			}
			theme = value;
		} else if (arg === "--out") {
			const value = argv[++index];
			if (!value) throw new Error("--out needs a path");
			output = path.resolve(value.replace(/^~(?=\/|$)/, os.homedir()));
		} else if (arg === "--keep-open") {
			keepOpen = true;
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				"Usage: bun tools/demo/record-hero-demo.ts --theme light|dark [--out <file.mov>] [--keep-open]",
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown option: ${arg}`);
		}
	}
	return {
		theme,
		output:
			output ??
			path.join(os.homedir(), "Movies", "citadel-demo", `hero-${theme}.mov`),
		keepOpen,
	};
};

const repoRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
	"..",
);
const scenario = "weekend";
const stagingDir = path.join(
	repoRoot,
	"target",
	"worktree-dev",
	"instances",
	scenario,
	"scenario-books",
);
const logPath = path.join(
	os.homedir(),
	"Movies",
	"citadel-demo",
	`hero-${Date.now()}.log`,
);

export async function recordHeroDemo(options: Options): Promise<void> {
	const progress = new ProgressReporter();
	const session = new CuaSession(`hero-${options.theme}-${Date.now()}`);
	const priorActivePid = session
		.listApps()
		.find((app) => app.active && app.pid !== undefined)?.pid;

	progress.update({
		stage: "⚠ Hands off mouse/keyboard",
		detail: `Starting ${options.theme} take in 5 seconds`,
		progress: 4,
		recording: false,
	});
	console.log(
		`[record] WARNING: hands off mouse/keyboard — starting ${options.theme} take in 5s`,
	);
	await sleep(5000);
	progress.update({
		stage: `Resetting ${options.theme} scenario`,
		detail: "Preparing library, covers and mock Hardcover",
		progress: 8,
	});

	stopExistingDevApp(scenario);
	mkdirSync(stagingDir, { recursive: true });
	const scenarioProcess = await launchScenario({
		repoRoot,
		scenario,
		theme: options.theme,
		logPath,
	});

	let recorder: DisplayRecorder | undefined;
	let displayId: number | undefined;
	let activeTarget: WindowTarget | undefined;
	let finderTargetOpen: WindowTarget | undefined;
	try {
		const window = await session.waitForWindow(
			{ appName: "citadel-desktop", title: "Citadel" },
			20_000,
		);
		const target: WindowTarget = {
			pid: window.pid,
			window_id: window.window_id,
		};
		activeTarget = target;
		await resetWebViewUiState(logPath);

		// WindowServer can list a new Tauri window before its AX tree exists.
		await session.waitFor(
			"Citadel accessibility window",
			() =>
				session
					.elements(target, { maxElements: 20 })
					.some((element) => element.role === "AXWindow"),
			15_000,
		);
		await sleep(300);

		const display = await session.createAgentDisplay(
			1512,
			982,
			`Citadel ${options.theme} demo`,
		);
		displayId = display.display_id;
		await session.moveWindowToDisplay(target, display, {
			width: 1280,
			height: 800,
		});
		await sleep(400);
		await session.bringToFront(target);

		// Wait for the hydrating grid, not a fixed sleep.
		await session.waitForElement(target, {
			role: "AXStaticText",
			labelContains: "Pride and Prejudice",
			timeoutMs: 25_000,
		});
		await session.waitForElement(target, {
			role: "AXPopUpButton",
			label: "Filter",
			timeoutMs: 10_000,
		});
		await sleep(600);

		if (options.theme === "light" || options.theme === "dark") {
			session.hideAgentCursorOverlay();
			recorder = new DisplayRecorder(display.display_id, options.output);
			await recorder.start();
			recorder.mark("start");
		}
		progress.update({
			stage: `Recording ${options.theme} take`,
			detail: "Rolling on virtual display",
			progress: 35,
			recording: recorder !== undefined,
		});

		const click = async (
			matcher: Parameters<CuaSession["clickElement"]>[1],
			pauseMs = 450,
			options?: Parameters<CuaSession["clickElement"]>[2],
		) => {
			const found = await session.waitForElement(target, matcher);
			recorder?.mark(
				"click",
				matcher.label ?? matcher.labelContains,
				found.center,
			);
			return session.clickElement(target, matcher, {
				pauseAfterMs: pauseMs,
				...options,
			});
		};

		// 1. Fantasy filter -> save as "This Weekend".
		await click({ role: "AXPopUpButton", label: "Filter" });
		await click({ role: "AXStaticText", label: "Tag, choose values" });
		await click({ role: "AXStaticText", label: "Fantasy" });
		session.pressKey(target, "escape");
		await sleep(350);
		await click({ role: "AXButton", label: "Save as shelf…", nth: 1 }, 600);
		await session.typeInto(
			target,
			{ role: "AXTextField", label: "Shelf name" },
			"This Weekend",
			40,
		);
		await click({ role: "AXButton", label: "Save" }, 900);
		await session.waitForText(target, "This Weekend");

		// 2. Edit Shelf -> Add source -> Want to read + Relaxation reads.
		await click({ role: "AXPopUpButton", label: "Shelf actions" }, 450);
		await click({ role: "AXMenuItem", label: "Edit Shelf" }, 550);
		await click({ role: "AXPopUpButton", label: "Filter" }, 400);
		await click({ role: "AXStaticText", label: "Add source…" }, 550);
		await click({ role: "AXStaticText", labelContains: "sample-reader" }, 650);
		await click({ role: "AXStaticText", label: "Want to read" }, 750);
		await click({ role: "AXStaticText", label: "Relaxation reads" }, 750);
		session.pressKey(target, "escape");
		await sleep(350);
		await click({ role: "AXButton", label: "Save" }, 850);
		await session.waitForElement(target, {
			role: "AXStaticText",
			label: "Pride and Prejudice, Jane Austen",
		});

		// Scroll the populated shelf.
		const books = await session.waitForElement(target, {
			role: "AXList",
			label: "Books",
		});
		await session.scroll(target, books.center, "down", 4);
		await sleep(750);
		await session.scroll(target, books.center, "up", 4);
		await sleep(450);

		// 3. All Books -> search for the staged title -> no match.
		await click({ role: "AXLink", label: "All Books" }, 550);
		const findBox = await session.waitForElement(target, {
			role: "AXComboBox",
			label: "Find",
		});
		recorder?.mark("click", "Find", findBox.center);
		await session.typeInto(
			target,
			{ role: "AXComboBox", label: "Find" },
			"Little Women",
			35,
		);
		await session.waitForElement(target, {
			role: "AXHeading",
			labelContains: "No books match",
		});
		await sleep(700);

		// 4. Drag Little Women.epub in from a minimal Finder window (no sidebar/toolbar/recents).
		const winBounds = session.windowBounds(target);
		const fx = Math.round(winBounds.x + winBounds.width - 310);
		const fy = Math.round(winBounds.y + winBounds.height - 250);
		spawnSync("open", [stagingDir]);
		const finderPid = await (async () => {
			const deadline = Date.now() + 5000;
			while (Date.now() < deadline) {
				const found = session
					.listApps()
					.find((app) => app.name === "Finder" && app.pid !== undefined);
				if (found?.pid !== undefined) return found.pid;
				await sleep(150);
			}
			throw new Error("Finder process not found");
		})();
		const finderWindow = await session.waitForWindow(
			{ pid: finderPid, title: "scenario-books" },
			5000,
		);
		const finderTarget: WindowTarget = {
			pid: finderPid,
			window_id: finderWindow.window_id,
		};
		finderTargetOpen = finderTarget;
		// Hide toolbar (also hides sidebar on macOS) and switch to Icon view.
		session.pressKey(finderTarget, "t", ["alt", "cmd"]);
		await sleep(150);
		session.pressKey(finderTarget, "1", ["cmd"]);
		await sleep(150);
		session.run("set_window_frame", {
			pid: finderTarget.pid,
			window_id: finderTarget.window_id,
			x: fx,
			y: fy,
			width: 240,
			height: 190,
		});
		await sleep(450);
		const file = await session.waitForElement(finderTarget, {
			role: "AXImage",
			label: "Little Women.epub",
		});
		const finderBounds = session.windowBounds(finderTarget);
		const fileScreen = {
			x: Math.round(finderBounds.x + file.center.x),
			y: Math.round(finderBounds.y + file.center.y),
		};
		const dropInCitadel = { x: 620, y: 420 };
		const fileInCitadel = {
			x: Math.round(fileScreen.x - winBounds.x),
			y: Math.round(fileScreen.y - winBounds.y),
		};
		const dropScreen = {
			x: Math.round(winBounds.x + dropInCitadel.x),
			y: Math.round(winBounds.y + dropInCitadel.y),
		};
		const dropInFinder = {
			x: Math.round(dropScreen.x - finderBounds.x),
			y: Math.round(dropScreen.y - finderBounds.y),
		};
		// Refresh Finder window screenshot state before foreground drag.
		session.run("get_window_state", {
			pid: finderTarget.pid,
			window_id: finderTarget.window_id,
			include_accessibility_tree: false,
			screenshot_out_file: `/tmp/citadel-frame-${finderTarget.window_id}.png`,
		});
		recorder?.mark("finder-drag-start", "Little Women.epub", fileInCitadel);
		session.run("drag", {
			target: { kind: "window", ...finderTarget },
			from_x: file.center.x,
			from_y: file.center.y,
			to_x: dropInFinder.x,
			to_y: dropInFinder.y,
			duration_ms: 1100,
			steps: 45,
			delivery_mode: "foreground",
		});
		recorder?.mark("finder-drag-end", "Little Women.epub", dropInCitadel);
		await sleep(350);
		// Close without flashing the sidebar in the recording.
		session.pressKey(finderTarget, "w", ["cmd"]);
		finderTargetOpen = undefined;
		await session.bringToFront(target);
		await sleep(900);

		// 5. Review and add the book.
		await click({ role: "AXButton", label: "Review books" }, 750);
		await click({ role: "AXButton", labelContains: "Add more details" }, 650);
		await click({ role: "AXButton", label: "Add to Library" }, 1400);
		await session.waitForElement(target, {
			role: "AXStaticText",
			label: "Little Women, Louisa May Alcott",
			timeoutMs: 10_000,
		});

		// 6. Details drawer -> close -> drag to This Weekend.
		await click(
			{ role: "AXStaticText", label: "Little Women, Louisa May Alcott" },
			1000,
		);
		await session.waitForElement(target, {
			role: "AXHeading",
			label: "Details",
		});
		await sleep(900);
		session.pressKey(target, "escape");
		await sleep(550);
		const card = await session.waitForElement(target, {
			role: "AXStaticText",
			label: "Little Women, Louisa May Alcott",
		});
		const shelfRow = await session.waitForElement(target, {
			role: "AXButton",
			label: "This Weekend",
		});
		recorder?.mark("drag-start", "Little Women", card.center);
		await session.drag(target, card.center, shelfRow.center, {
			durationMs: 3000,
			steps: 70,
		});
		recorder?.mark("drag-end", "This Weekend", shelfRow.center);
		await sleep(1300);

		// 7. Open shelf -> select two source books -> Exclude from shelf.
		await click({ role: "AXButton", label: "This Weekend" }, 1000);
		await session.waitForElement(target, {
			role: "AXHeading",
			label: "This Weekend",
		});
		await session.waitForElement(target, {
			role: "AXStaticText",
			label: "Little Women, Louisa May Alcott",
		});
		await click(
			{
				role: "AXStaticText",
				label: "The Secret Garden, Frances Hodgson Burnett",
			},
			350,
			{ modifier: ["cmd"] },
		);
		await click(
			{
				role: "AXStaticText",
				label: "The Hound of the Baskervilles, Arthur Conan Doyle",
			},
			500,
			{ modifier: ["cmd"] },
		);
		await click({ role: "AXButton", label: "Exclude from shelf" }, 1600);
		await sleep(1800);
		recorder?.mark("end");
	} catch (error) {
		if (activeTarget) {
			const diagPrefix = path.join(
				path.dirname(options.output),
				"diagnostics",
				`fail-${options.theme}-${Date.now()}`,
			);
			session.saveDiagnostic(activeTarget, diagPrefix);
			console.error(`[record] diagnostic saved to ${diagPrefix}.{png,ax.json}`);
		}
		progress.update({
			stage: `Hero demo (${options.theme}) failed`,
			detail: error instanceof Error ? error.message : String(error),
			progress: 35,
			recording: false,
		});
		throw error;
	} finally {
		if (recorder) {
			await recorder.stop();
			console.log(`[record] wrote ${options.output}`);
			console.log(`[record] timeline ${options.output}.timeline.json`);
		}
		if (!options.keepOpen) {
			await scenarioProcess.stop();
		}
		if (finderTargetOpen) {
			try {
				session.pressKey(finderTargetOpen, "t", ["alt", "cmd"]);
				session.pressKey(finderTargetOpen, "w", ["cmd"]);
			} catch {
				// Best effort close.
			}
			finderTargetOpen = undefined;
		}
		if (displayId !== undefined) session.removeAgentDisplay(displayId);
		if (priorActivePid !== undefined) {
			try {
				session.run("bring_to_front", { pid: priorActivePid });
			} catch {
				// Best effort restore.
			}
		}
		session.endSession();
		progress.cleanup();
	}
}

if (import.meta.main) {
	const options = parseArgs(process.argv.slice(2));
	recordHeroDemo(options)
		.then(() => {
			const progress = new ProgressReporter();
			progress.update({
				stage: `Hero demo (${options.theme}) recorded`,
				detail: path.basename(options.output),
				progress: 100,
				recording: false,
			});
			writeFileSync(
				path.join(path.dirname(options.output), "last-take.txt"),
				`${options.output}\n`,
			);
			process.exit(0);
		})
		.catch((error) => {
			console.error("[record] failed:", error);
			spawnSync("pkill", ["-f", "screencapture -v -D"]);
			process.exit(1);
		});
}
