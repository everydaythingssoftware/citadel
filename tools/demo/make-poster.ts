// Renders the hero video posters: Citadel's icon over the word "demo" on a
// soft radial backdrop, in light and dark. Needs ImageMagick 7 (`magick`).
//
// Usage:
//   bun tools/demo/make-poster.ts [dir]   (default ~/Movies/citadel-demo)
// Writes hero-poster-light.png and hero-poster-dark.png into dir.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface PosterTheme {
	name: "light" | "dark";
	centre: string;
	edge: string;
	text: string;
	shadow: string;
}

const THEMES: readonly PosterTheme[] = [
	{
		name: "light",
		centre: "#fcfcfa",
		edge: "#f3f2ef",
		text: "#4a4846",
		shadow: "rgba(60,50,40,0.28)",
	},
	{
		name: "dark",
		centre: "#2b2a28",
		edge: "#1a1918",
		text: "#d9d6d0",
		shadow: "rgba(0,0,0,0.65)",
	},
];

const WIDTH = 1280;
const HEIGHT = 800;
const ICON_SIZE = 172;
const ICON_TOP = 255;
const TEXT_TOP = 475;
const TEXT_SIZE = 56;
// Space the shadow adds to the left and top of the merged icon.
const SHADOW_PAD = { x: 26, y: 25 };
const FONT = "/System/Library/Fonts/Supplemental/Georgia.ttf";

const repoRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);
const icon = path.join(repoRoot, "src-tauri", "icons", "icon.png");
const dir = path.resolve(
	process.argv[2] ?? path.join(os.homedir(), "Movies", "citadel-demo"),
);

const render = (theme: PosterTheme): string => {
	const output = path.join(dir, `hero-poster-${theme.name}.png`);
	const iconLeft = (WIDTH - ICON_SIZE) / 2;
	const args = [
		"-size",
		`${WIDTH}x${HEIGHT}`,
		`radial-gradient:${theme.centre}-${theme.edge}`,
		"(",
		icon,
		"-resize",
		`${ICON_SIZE}x${ICON_SIZE}`,
		"(",
		"+clone",
		"-background",
		theme.shadow,
		"-shadow",
		"100x14+0+10",
		")",
		"+swap",
		"-background",
		"none",
		"-layers",
		"merge",
		"+repage",
		")",
		"-gravity",
		"northwest",
		"-geometry",
		`+${iconLeft - SHADOW_PAD.x}+${ICON_TOP - SHADOW_PAD.y}`,
		"-composite",
		"-gravity",
		"north",
		"-font",
		FONT,
		"-pointsize",
		String(TEXT_SIZE),
		"-fill",
		theme.text,
		"-annotate",
		`+0+${TEXT_TOP}`,
		"demo",
		"-alpha",
		"off",
		output,
	];
	const result = spawnSync("magick", args, { stdio: "inherit" });
	if (result.status !== 0) {
		throw new Error(`magick exited with code ${result.status}`);
	}
	return output;
};

for (const theme of THEMES) {
	console.log(`[poster] ${render(theme)}`);
}
