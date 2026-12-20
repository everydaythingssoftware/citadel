// Builds the README hero videos, one per theme: that theme's poster → full
// take. The take is speed-ramped without a cursor, faded in from the poster,
// and then one cursor is composited over it, once the poster has faded.
//
// Run make-poster.ts first.
//
// Usage:
//   bun tools/demo/combine-hero.ts [dir]   (default ~/Movies/citadel-demo)
// Writes citadel-hero-light.mp4 and citadel-hero-dark.mp4 into dir.
import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	CURSOR_PNG,
	cursorOverlay,
	dragWindow,
	fmt,
	rampedWaypoints,
	rampFilter,
	readTimeline,
	runFfmpeg,
	X264_ARGS,
} from "./encode-hero";

const POSTER_HOLD = 1.4;
const POSTER_FADE = 0.45;

const dir = path.resolve(
	process.argv[2] ?? path.join(os.homedir(), "Movies", "citadel-demo"),
);
const takeOffset = POSTER_HOLD - POSTER_FADE;

for (const theme of ["light", "dark"] as const) {
	const poster = path.join(dir, `hero-poster-${theme}.png`);
	const mov = path.join(dir, `hero-${theme}.mov`);
	const bare = path.join(dir, `hero-${theme}-nocursor.mp4`);
	const output = path.join(dir, `citadel-hero-${theme}.mp4`);
	const events = readTimeline(mov);
	const drag = dragWindow(events);

	runFfmpeg([
		"-i",
		mov,
		"-filter_complex",
		rampFilter(drag, "[out]").join(";"),
		"-map",
		"[out]",
		...X264_ARGS,
		"-crf",
		"16",
		bare,
	]);

	const waypoints = rampedWaypoints(events, drag).map((p) => ({
		...p,
		t: p.t + takeOffset,
	}));
	const filter = [
		"[0:v]format=yuv420p,setsar=1,fps=30,settb=1/30[poster]",
		"[1:v]format=yuv420p,setsar=1,fps=30,settb=1/30[take]",
		`[poster][take]xfade=transition=fade:duration=${fmt(POSTER_FADE)}:offset=${fmt(takeOffset)}[base]`,
		...cursorOverlay("[base]", "[2:v]", "[out]", waypoints, POSTER_HOLD),
	];

	runFfmpeg([
		"-loop",
		"1",
		"-t",
		fmt(POSTER_HOLD),
		"-r",
		"30",
		"-i",
		poster,
		"-i",
		bare,
		"-loop",
		"1",
		"-i",
		CURSOR_PNG,
		"-filter_complex",
		filter.join(";"),
		"-map",
		"[out]",
		...X264_ARGS,
		output,
	]);

	const mb = (statSync(output).size / (1024 * 1024)).toFixed(2);
	console.log(
		`[combine] ${path.basename(output)}: ${waypoints.length} waypoints, ${mb} MB`,
	);
}
