import clsx from "clsx";
import { type ReactNode, useRef, useState } from "react";
import type { ContextMenuEntry, ContextMenuState } from "@/lib/context-menu";
import { ContextMenu } from "./ContextMenu";
import styles from "./PullDownButton.module.css";

export interface PullDownButtonProps {
	/** Says what the menu sets, e.g. "Sort" or "Group by Series". */
	label: ReactNode;
	/** A glyph before the label, where the frame shows one (Windows). */
	icon?: ReactNode;
	/** The menu's accessible name. */
	menuLabel: string;
	/** Read when the menu opens, so it shows the current state. */
	items: () => ContextMenuEntry[];
	/** Called as the menu opens: a chance to load what it lists. */
	onOpen?: () => void;
	/** Something it sets is on (a filter applied): the button stays lit. */
	active?: boolean;
	className?: string;
}

/**
 * A labelled button that opens a menu below it: an NSPopUpButton in pull-down
 * mode on the Mac, a command bar's drop-down button on Windows.
 */
export const PullDownButton = ({
	label,
	icon,
	menuLabel,
	items,
	onOpen,
	active = false,
	className,
}: PullDownButtonProps) => {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const [menu, setMenu] = useState<ContextMenuState | null>(null);
	const open = () => {
		const rect = buttonRef.current?.getBoundingClientRect();
		if (!rect) return;
		onOpen?.();
		setMenu({
			x: rect.left,
			y: rect.bottom + 4,
			items: items(),
			label: menuLabel,
		});
	};
	return (
		<>
			<button
				ref={buttonRef}
				type="button"
				className={clsx(styles.button, className)}
				aria-haspopup="menu"
				aria-expanded={menu !== null}
				data-open={menu !== null || undefined}
				data-active={active || undefined}
				onPointerDown={(event) => {
					// Opens on press, as a menu does, not on release.
					if (event.button !== 0 || menu !== null) return;
					event.preventDefault();
					open();
				}}
				onKeyDown={(event) => {
					if (
						event.key === "Enter" ||
						event.key === " " ||
						event.key === "ArrowDown"
					) {
						event.preventDefault();
						open();
					}
				}}
			>
				{icon !== undefined && (
					<span className={styles.icon} aria-hidden="true">
						{icon}
					</span>
				)}
				<span className={styles.label}>{label}</span>
				<svg
					className={styles.chevron}
					width="8"
					height="8"
					viewBox="0 0 10 10"
					fill="none"
					aria-hidden="true"
				>
					<path
						d="m2 3.5 3 3 3-3"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</button>
			<ContextMenu
				menu={menu}
				returnFocusRef={buttonRef}
				onClose={() => setMenu(null)}
			/>
		</>
	);
};
