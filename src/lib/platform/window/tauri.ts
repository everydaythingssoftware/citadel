import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { commands } from "@/bindings";
import { dragOutGuard } from "@/lib/drag-out-guard";
import { none, some } from "@/lib/option";
import type { OperatingSystem } from "../os";
import { localFile } from "../local-file";
import type { CaptionButtons, WindowAdapter } from "../types";

// The drag plugin needs an image; this one shows nothing.
const BLANK_PNG =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const dragIconFor = async (path: string): Promise<string> =>
	(await commands.clbQueryFileIcon(path)) ?? BLANK_PNG;

const tauriCaptionButtons: CaptionButtons = {
	minimize: () => getCurrentWindow().minimize(),
	toggleMaximize: () => getCurrentWindow().toggleMaximize(),
	close: () => getCurrentWindow().close(),
	onMaximizedChange: async (handler) => {
		const window = getCurrentWindow();
		const unlisten = await window.onResized(async () => {
			handler(await window.isMaximized());
		});
		handler(await window.isMaximized());
		return unlisten;
	},
};

/** Windows' main window has no system title bar: Citadel draws it. */
export const createTauriWindow = (os: OperatingSystem): WindowAdapter => ({
	isMain: getCurrentWindow().label === "main",
	show: async () => {
		const window = getCurrentWindow();
		await window.show();
		await window.setFocus();
	},
	hide: () => getCurrentWindow().hide(),
	toggleFullscreen: some(async () => {
		const window = getCurrentWindow();
		await window.setFullscreen(!(await window.isFullscreen()));
	}),
	openSettings: () => commands.clbCmdOpenSettings(),
	setTheme: (theme) => getCurrentWindow().setTheme(theme),
	setBackgroundColor: (color) => getCurrentWindow().setBackgroundColor(color),
	hideOnClose: () =>
		getCurrentWindow().onCloseRequested((event) => {
			event.preventDefault();
			void getCurrentWindow().hide();
		}),
	// The webview takes file drops natively and reports their paths.
	onFileDrag: (handler) =>
		getCurrentWebview().onDragDropEvent(({ payload }) => {
			switch (payload.type) {
				case "enter":
					handler({ type: "enter" });
					break;
				case "leave":
					handler({ type: "leave" });
					break;
				case "drop":
					handler({ type: "drop", files: payload.paths.map(localFile) });
					break;
			}
		}),
	startDrag: some(async (files, iconPath) => {
		const [first] = files;
		if (first === undefined) return;
		const icon = iconPath ?? (await dragIconFor(first));
		dragOutGuard.begin();
		try {
			await startDrag({ item: files, icon, mode: "copy" }, () =>
				dragOutGuard.end(),
			);
		} catch (error) {
			dragOutGuard.end();
			throw error;
		}
	}),
	captionButtons:
		os === "windows" && getCurrentWindow().label === "main"
			? some(tauriCaptionButtons)
			: none(),
	onActiveChange: async (handler) => {
		const window = getCurrentWindow();
		// The window starts hidden and is shown after first paint, so the
		// first answer to isFocused() is often "no". If a focus event has
		// arrived by the time that answer does, the event is newer: a late
		// "no" must not leave the window greyed out while it is in front.
		let heardEvent = false;
		const unlisten = await window.onFocusChanged(({ payload }) => {
			heardEvent = true;
			handler(payload);
		});
		const focused = await window.isFocused();
		if (!heardEvent) handler(focused);
		return unlisten;
	},
	// macOS reports the end of a full-screen transition as a resize.
	onFullscreenChange: async (handler) => {
		const window = getCurrentWindow();
		const unlisten = await window.onResized(async () =>
			handler(await window.isFullscreen()),
		);
		handler(await window.isFullscreen());
		return unlisten;
	},
});
