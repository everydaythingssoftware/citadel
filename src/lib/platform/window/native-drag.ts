import type { OperatingSystem } from "../os";

/**
 * Where a native drag is over the page, in CSS pixels. Tauri calls the
 * position physical, but only Windows (WebView2) reports device pixels:
 * macOS (WKWebView) reports the window's points and Linux (WebKitGTK) the
 * widget's logical pixels, both already CSS pixels. Read from wry 0.57's
 * drag_drop handlers and tauri-runtime-wry 2.12, which passes them on
 * unscaled.
 */
export const nativeDragPoint = (
	position: { x: number; y: number },
	os: OperatingSystem,
	devicePixelRatio: number,
): { x: number; y: number } => {
	if (os !== "windows" || !(devicePixelRatio > 0)) return position;
	return {
		x: position.x / devicePixelRatio,
		y: position.y / devicePixelRatio,
	};
};

/** A dragged cover is drawn at half the width it has in the grid. */
export const DRAG_IMAGE_SHARE = 0.5;

/** The width, in CSS pixels, of the image under the pointer for a cover. */
export const dragImageWidth = (coverWidth: number): number =>
	Math.max(24, Math.round(coverWidth * DRAG_IMAGE_SHARE));
