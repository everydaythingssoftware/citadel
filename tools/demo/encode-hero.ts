// Encodes a raw Citadel hero demo .mov (captured without the OS pointer) into
// a 1280x800 H.264 MP4, using its .timeline.json sidecar to:
//   1. Speed-ramp the native shelf drag with a 5-part ease-in-out curve.
//   2. Composite one macOS arrow cursor that eases between click waypoints
//      and tracks drags; waypoints are remapped onto the ramped timeline.
//
// Usage:
//   bun tools/demo/encode-hero.ts <input.mov> <output.mp4> [--no-cursor]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface TimelineEvent {
	atMs: number;
	event: string;
	detail?: string;
	x?: number;
	y?: number;
}

export interface Waypoint {
	t: number;
	x: number;
	y: number;
	/** The segment arriving at this waypoint is linear (a drag), not eased. */
	linear?: boolean;
}

interface RampSegment {
	fromFraction: number;
	toFraction: number;
	speed: number;
}

// Lifts gently (2x), accelerates (4.5x), swoops (8x), decelerates, settles.
const DRAG_RAMP: readonly RampSegment[] = [
	{ fromFraction: 0.0, toFraction: 0.12, speed: 2.0 },
	{ fromFraction: 0.12, toFraction: 0.28, speed: 4.5 },
	{ fromFraction: 0.28, toFraction: 0.72, speed: 8.0 },
	{ fromFraction: 0.72, toFraction: 0.88, speed: 4.5 },
	{ fromFraction: 0.88, toFraction: 1.0, speed: 2.0 },
];

// Window position inside the 1512x982 agent display.
export const CROP = "crop=1280:800:116:91";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const CURSOR_PNG = path.join(SCRIPT_DIR, "assets", "macos-arrow.png");
// Cursor PNG is 48x60 (2x), scaled to 24x30; the tip sits at (4.5, 3.5).
const HOTSPOT = { x: 4.5, y: 3.5 };

export const fmt = (n: number): string => n.toFixed(3);

export const readTimeline = (movPath: string): TimelineEvent[] => {
	const timelinePath = `${movPath}.timeline.json`;
	if (!existsSync(timelinePath)) {
		throw new Error(`Timeline sidecar not found: ${timelinePath}`);
	}
	return JSON.parse(readFileSync(timelinePath, "utf8")) as TimelineEvent[];
};

export interface DragWindow {
	start: number;
	end: number;
	duration: number;
	ramped: number;
}

export const dragWindow = (events: readonly TimelineEvent[]): DragWindow => {
	const start = events.find((e) => e.event === "drag-start");
	const end = events.find((e) => e.event === "drag-end");
	if (!start || !end || end.atMs <= start.atMs) {
		throw new Error("Missing or invalid drag-start/drag-end markers");
	}
	const duration = (end.atMs - start.atMs) / 1000;
	const ramped = DRAG_RAMP.reduce(
		(total, seg) =>
			total + (duration * (seg.toFraction - seg.fromFraction)) / seg.speed,
		0,
	);
	return { start: start.atMs / 1000, end: end.atMs / 1000, duration, ramped };
};

/** Maps a raw-capture time onto the speed-ramped output timeline. */
export const rampTime = (t: number, drag: DragWindow): number => {
	if (t <= drag.start) return t;
	if (t >= drag.end) return t - (drag.duration - drag.ramped);
	let out = drag.start;
	for (const seg of DRAG_RAMP) {
		const segStart = drag.start + drag.duration * seg.fromFraction;
		const segEnd = drag.start + drag.duration * seg.toFraction;
		if (t <= segStart) break;
		out += (Math.min(t, segEnd) - segStart) / seg.speed;
	}
	return out;
};

/** Cursor waypoints on the ramped timeline, with drags tracked linearly. */
export const rampedWaypoints = (
	events: readonly TimelineEvent[],
	drag: DragWindow,
): Waypoint[] => {
	const points: Waypoint[] = [];
	for (const e of events) {
		if (e.x === undefined || e.y === undefined) continue;
		const t = e.atMs / 1000;
		if (e.event === "drag-end") {
			const startPoint = points[points.length - 1];
			if (!startPoint) continue;
			for (const seg of DRAG_RAMP) {
				const f = seg.toFraction;
				points.push({
					t: rampTime(drag.start + drag.duration * f, drag),
					x: startPoint.x + (e.x - startPoint.x) * f,
					y: startPoint.y + (e.y - startPoint.y) * f,
					linear: true,
				});
			}
			continue;
		}
		points.push({
			t: rampTime(t, drag),
			x: e.x,
			y: e.y,
			linear: e.event === "finder-drag-end",
		});
	}
	return points;
};

const coordExpr = (waypoints: readonly Waypoint[], axis: "x" | "y"): string => {
	const first = waypoints[0];
	const last = waypoints[waypoints.length - 1];
	if (!first || !last) return "0";
	const val = (w: Waypoint) => (axis === "x" ? w.x : w.y) - HOTSPOT[axis];
	let expr = fmt(val(last));
	for (let i = waypoints.length - 1; i >= 1; i--) {
		const prev = waypoints[i - 1];
		const curr = waypoints[i];
		if (!prev || !curr) continue;
		const p0 = val(prev);
		const p1 = val(curr);
		const dt = curr.t - prev.t;
		if (dt <= 0.01 || Math.abs(p1 - p0) < 0.5) {
			expr = `if(lt(t,${fmt(curr.t)}),${fmt(p0)},${expr})`;
			continue;
		}
		if (curr.linear) {
			const u = `(t-${fmt(prev.t)})/${fmt(dt)}`;
			expr = `if(lt(t,${fmt(curr.t)}),${fmt(p0)}+${fmt(p1 - p0)}*${u},${expr})`;
			continue;
		}
		// Rest at the previous point, then glide in with cubic ease-in-out.
		const travel = Math.min(0.65, Math.max(0.28, dt * 0.5));
		const moveStart = Math.max(prev.t, curr.t - travel);
		const u = `(t-${fmt(moveStart)})/${fmt(curr.t - moveStart)}`;
		const ease = `if(lt(${u},0.5),4*pow(${u},3),1-pow(-2*${u}+2,3)/2)`;
		const glide = `${fmt(p0)}+${fmt(p1 - p0)}*(${ease})`;
		const seg =
			moveStart > prev.t + 0.01
				? `if(lt(t,${fmt(moveStart)}),${fmt(p0)},${glide})`
				: glide;
		expr = `if(lt(t,${fmt(curr.t)}),${seg},${expr})`;
	}
	return `if(lt(t,${fmt(first.t)}),${fmt(val(first))},${expr})`;
};

/** filter_complex fragment overlaying the cursor ([cursorInput]) onto [inLabel]. */
export const cursorOverlay = (
	inLabel: string,
	cursorInput: string,
	outLabel: string,
	waypoints: readonly Waypoint[],
	visibleFrom = 0,
): string[] => [
	`${cursorInput}scale=24:30:flags=lanczos,format=rgba[cur]`,
	`${inLabel}[cur]overlay=x='${coordExpr(waypoints, "x")}':y='${coordExpr(
		waypoints,
		"y",
	)}':eval=frame:shortest=1:enable='gte(t,${fmt(visibleFrom)})'${outLabel}`,
];

/** filter_complex fragment cropping and speed-ramping [0:v] into outLabel. */
export const rampFilter = (drag: DragWindow, outLabel: string): string[] => {
	const parts: string[] = [];
	const n = DRAG_RAMP.length + 2;
	const splits = Array.from({ length: n }, (_, i) => `[s${i}]`);
	parts.push(`[0:v]${CROP},setsar=1,split=${n}${splits.join("")}`);
	parts.push(`[s0]trim=0:${fmt(drag.start)},setpts=PTS-STARTPTS[pre]`);
	const labels = ["[pre]"];
	DRAG_RAMP.forEach((seg, i) => {
		const a = drag.start + drag.duration * seg.fromFraction;
		const b = drag.start + drag.duration * seg.toFraction;
		parts.push(
			`[s${i + 1}]trim=${fmt(a)}:${fmt(b)},setpts=(PTS-STARTPTS)/${fmt(seg.speed)}[d${i}]`,
		);
		labels.push(`[d${i}]`);
	});
	parts.push(
		`[s${n - 1}]trim=start=${fmt(drag.end)},setpts=PTS-STARTPTS[post]`,
	);
	labels.push("[post]");
	parts.push(
		`${labels.join("")}concat=n=${labels.length}:v=1:a=0,fps=30${outLabel}`,
	);
	return parts;
};

export const X264_ARGS = [
	"-c:v",
	"libx264",
	"-preset",
	"slow",
	"-crf",
	"24",
	"-pix_fmt",
	"yuv420p",
	"-an",
	"-movflags",
	"+faststart",
];

export const runFfmpeg = (args: string[]): void => {
	const result = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], {
		stdio: "inherit",
	});
	if (result.status !== 0) {
		throw new Error(`ffmpeg exited with code ${result.status}`);
	}
};

const main = () => {
	const args = process.argv.slice(2);
	const noCursor = args.includes("--no-cursor");
	const [inputArg, outputArg] = args.filter((a) => !a.startsWith("--"));
	if (!inputArg || !outputArg) {
		console.error(
			"Usage: bun tools/demo/encode-hero.ts <input.mov> <output.mp4> [--no-cursor]",
		);
		process.exit(1);
	}
	const input = path.resolve(inputArg);
	const output = path.resolve(outputArg);
	const events = readTimeline(input);
	const drag = dragWindow(events);
	const waypoints = rampedWaypoints(events, drag);

	const filter = rampFilter(drag, noCursor ? "[out]" : "[ramped]");
	if (!noCursor) {
		filter.push(...cursorOverlay("[ramped]", "[1:v]", "[out]", waypoints));
	}
	runFfmpeg([
		"-i",
		input,
		...(noCursor ? [] : ["-loop", "1", "-i", CURSOR_PNG]),
		"-filter_complex",
		filter.join(";"),
		"-map",
		"[out]",
		...X264_ARGS,
		output,
	]);
	const mb = (statSync(output).size / (1024 * 1024)).toFixed(2);
	console.log(
		`[encode] ${path.basename(output)}: ${waypoints.length} waypoints, drag ${fmt(drag.duration)}s → ${fmt(drag.ramped)}s, ${mb} MB`,
	);
};

if (import.meta.main) main();
