import { type ReactNode, useEffect, useState } from "react";
import { UploadToolbarStatus } from "@/components/organisms/BookUploads";
import { AddBookButton } from "@/components/organisms/AddBook";
import { Tooltip } from "@/components/ui";
import type { HistoryButtons } from "@/lib/hooks/use-history-buttons";
import type { Option } from "@/lib/option";
import type { CaptionButtons } from "@/lib/platform/types";
import styles from "./Frame.module.css";

const BackGlyph = () => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 16 16"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="M10 3 5 8l5 5"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const ForwardGlyph = () => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 16 16"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="m6 3 5 5-5 5"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

interface ToolbarProps {
	sidebarToggles: ReactNode;
	history: HistoryButtons;
	/** Where the app draws its own window (Windows): its caption buttons. */
	captionButtons: Option<CaptionButtons>;
	/** Receives the element pages put their compact title into. */
	toolbarTitleRef: (element: HTMLElement | null) => void;
	/** Receives the element pages put their own commands into. */
	toolbarActionsRef: (element: HTMLElement | null) => void;
}

/**
 * The window's toolbar, the same on every platform: the sidebar toggle and
 * Back and Forward on glass buttons, and the page's title once its own has
 * scrolled away. Adding books belongs to the sidebar; finding and viewing
 * to the page. Where the app draws its own window, the caption buttons
 * close the row.
 */
export const Toolbar = ({
	sidebarToggles,
	history,
	captionButtons,
	toolbarTitleRef,
	toolbarActionsRef,
}: ToolbarProps) => (
	<>
		<div className={styles.toolbarLeading} data-tauri-drag-region>
			{sidebarToggles}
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
			{/* A phone has no sidebar on screen, so Add Book stays here. */}
			<AddBookButton className={`${styles.macItem} ${styles.phoneOnly}`} />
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
