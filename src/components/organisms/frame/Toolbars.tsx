import { type ReactNode, useEffect, useState } from "react";
import { UploadToolbarStatus } from "@/components/organisms/BookUploads";
import { Tooltip } from "@/components/ui";
import type { HistoryButtons } from "@/lib/hooks/use-history-buttons";
import type { Option } from "@/lib/option";
import type { CaptionButtons } from "@/lib/platform/types";
import { FluentArrowLeft } from "@/components/icons/FluentGlyphs";
import appIcon from "@/assets/app-icon-32.png";
import styles from "./Frame.module.css";

const BackGlyph = () => (
	<svg
		width="15"
		height="15"
		viewBox="0 0 16 16"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="M10 3 5 8l5 5"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const ForwardGlyph = () => (
	<svg
		width="15"
		height="15"
		viewBox="0 0 16 16"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="m6 3 5 5-5 5"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

interface MacToolbarProps {
	sidebarToggles: ReactNode;
	/** Back and Forward; none in a browser, which has its own. */
	history: HistoryButtons | null;
	/** Receives the element pages put their compact title into. */
	toolbarTitleRef: (element: HTMLElement | null) => void;
	/** Receives the element pages put their own commands into. */
	toolbarActionsRef: (element: HTMLElement | null) => void;
}

/**
 * The Mac's toolbar: the sidebar toggle and Back and Forward on glass
 * buttons, and the page's title once its own has scrolled away. Adding
 * books belongs to the sidebar; finding and viewing to the page.
 */
export const MacToolbar = ({
	sidebarToggles,
	history,
	toolbarTitleRef,
	toolbarActionsRef,
}: MacToolbarProps) => (
	<>
		<div className={styles.toolbarLeading} data-tauri-drag-region>
			{sidebarToggles}
			{history !== null && (
				<div className={styles.historyGroup}>
					<Tooltip label="Back">
						<button
							type="button"
							className={styles.historyButton}
							aria-label="Back"
							disabled={!history.canGoBack}
							onClick={history.back}
						>
							<BackGlyph />
						</button>
					</Tooltip>
					<Tooltip label="Forward">
						<button
							type="button"
							className={styles.historyButton}
							aria-label="Forward"
							disabled={!history.canGoForward}
							onClick={history.forward}
						>
							<ForwardGlyph />
						</button>
					</Tooltip>
				</div>
			)}
			<div
				ref={toolbarTitleRef}
				className={styles.toolbarTitle}
				data-tauri-drag-region
			/>
		</div>
		<div className={styles.toolbarTrailing} data-tauri-drag-region>
			{/* At the trailing end, where it stays put: after the title, it
			    moved with each page's name. */}
			<UploadToolbarStatus />
			<div ref={toolbarActionsRef} className={styles.toolbarActions} />
		</div>
	</>
);

interface WindowsTitleBarProps {
	sidebarToggle: ReactNode;
	/** Back and Forward; none in a browser, which has its own. */
	history: HistoryButtons | null;
	captionButtons: Option<CaptionButtons>;
	/** Receives the element pages put their compact title into. */
	toolbarTitleRef: (element: HTMLElement | null) => void;
	/** Receives the element pages put their own commands into. */
	toolbarActionsRef: (element: HTMLElement | null) => void;
}

/**
 * Windows' title bar, drawn by the app as Settings draws its own: Back, the
 * pane's toggle and the app's name, with the page's name after it once its
 * own has scrolled away; then the page's commands and the caption buttons.
 * Finding belongs to the page, in its find row.
 */
export const WindowsTitleBar = ({
	sidebarToggle,
	history,
	captionButtons,
	toolbarTitleRef,
	toolbarActionsRef,
}: WindowsTitleBarProps) => (
	<>
		<div className={styles.titleLeading} data-tauri-drag-region>
			{history !== null && (
				<Tooltip label="Back (Alt+Left)">
					<button
						type="button"
						className={styles.titleBack}
						aria-label="Back"
						disabled={!history.canGoBack}
						onClick={history.back}
					>
						<FluentArrowLeft />
					</button>
				</Tooltip>
			)}
			{sidebarToggle}
			<img className={styles.appMark} src={appIcon} alt="" />
			<span className={styles.appName} data-tauri-drag-region>
				Citadel
			</span>
			<div
				ref={toolbarTitleRef}
				className={styles.toolbarTitle}
				data-tauri-drag-region
			/>
		</div>
		<div className={styles.titleCentre} data-tauri-drag-region />
		<div className={styles.titleTrailing} data-tauri-drag-region>
			<div ref={toolbarActionsRef} className={styles.toolbarActions} />
			<UploadToolbarStatus />
			{captionButtons.isSome && (
				<CaptionButtonRow buttons={captionButtons.value} />
			)}
		</div>
	</>
);

const CaptionButtonRow = ({ buttons }: { buttons: CaptionButtons }) => {
	const [maximized, setMaximized] = useState(false);
	useEffect(() => {
		let unlisten: (() => void) | undefined;
		let gone = false;
		void buttons.onMaximizedChange(setMaximized).then((stop) => {
			if (gone) stop();
			else unlisten = stop;
		});
		return () => {
			gone = true;
			unlisten?.();
		};
	}, [buttons]);
	return (
		<div className={styles.captionButtons}>
			<button
				type="button"
				className={styles.captionButton}
				aria-label="Minimize"
				tabIndex={-1}
				onClick={() => void buttons.minimize()}
			>
				<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
					<path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
				</svg>
			</button>
			<button
				type="button"
				className={styles.captionButton}
				aria-label={maximized ? "Restore" : "Maximize"}
				tabIndex={-1}
				onClick={() => void buttons.toggleMaximize()}
			>
				{maximized ? (
					<svg
						width="10"
						height="10"
						viewBox="0 0 10 10"
						fill="none"
						aria-hidden="true"
					>
						<rect
							x="0.5"
							y="2.5"
							width="7"
							height="7"
							rx="1"
							stroke="currentColor"
						/>
						<path
							d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1"
							stroke="currentColor"
						/>
					</svg>
				) : (
					<svg
						width="10"
						height="10"
						viewBox="0 0 10 10"
						fill="none"
						aria-hidden="true"
					>
						<rect
							x="0.5"
							y="0.5"
							width="9"
							height="9"
							rx="1.5"
							stroke="currentColor"
						/>
					</svg>
				)}
			</button>
			<button
				type="button"
				className={styles.captionButton}
				data-close
				aria-label="Close"
				tabIndex={-1}
				onClick={() => void buttons.close()}
			>
				<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
					<path
						d="m0.5 0.5 9 9M9.5 0.5l-9 9"
						stroke="currentColor"
						strokeWidth="1"
					/>
				</svg>
			</button>
		</div>
	);
};
