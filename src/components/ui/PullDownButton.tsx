import clsx from "clsx";
import { type ReactNode, useRef, useState } from "react";
import type { ContextMenuEntry, ContextMenuState } from "@/lib/context-menu";
import { ContextMenu } from "./ContextMenu";
import { Tooltip } from "./Tooltip";
import styles from "./PullDownButton.module.css";

export interface PullDownButtonProps {
	/** Says what the menu sets, e.g. "Sort" or "Group by Series". */
	label: ReactNode;
	/** The menu's accessible name. */
	menuLabel: string;
	/** Read when the menu opens, so it shows the current state. */
	items: () => ContextMenuEntry[];
	/** Called as the menu opens: a chance to load what it lists. */
	onOpen?: () => void;
	/** Something it sets is on (a filter applied): the button stays lit. */
	active?: boolean;
	/** The pull-down's chevron; off for a "…" button or a chip's verb. */
	chevron?: boolean;
	/** Read aloud in place of the label, e.g. "Shelf actions". */
	accessibleLabel?: string;
	disabled?: boolean;
	/** Draws it from the caller's styles alone, not as a toolbar button. */
	bare?: boolean;
	/** Opens the menu above it, for a button at the window's bottom. */
	above?: boolean;
	/** A tooltip naming it: an icon-only button must have one. */
	tooltip?: string;
	className?: string;
}

/**
 * A labelled button that opens a menu below it: an NSPopUpButton in pull-down
 * mode on the Mac, a command bar's drop-down button on Windows.
 */
export const PullDownButton = ({
	label,
	menuLabel,
	items,
	onOpen,
	active = false,
	chevron = true,
	accessibleLabel,
	disabled = false,
	bare = false,
	above = false,
	tooltip,
	className,
}: PullDownButtonProps) => {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const [menu, setMenu] = useState<ContextMenuState | null>(null);
	const [suppressTooltip, setSuppressTooltip] = useState(false);
	const open = () => {
		const rect = buttonRef.current?.getBoundingClientRect();
		if (!rect) return;
		setSuppressTooltip(true);
		onOpen?.();
		setMenu({
			x: rect.left,
			y: above ? rect.top - 6 : rect.bottom + 4,
			above,
			items: items(),
			label: menuLabel,
		});
	};
	const button = (
		<button
			ref={buttonRef}
			type="button"
			className={clsx(!bare && styles.button, className)}
			aria-haspopup="menu"
			aria-label={accessibleLabel}
			disabled={disabled}
			aria-expanded={menu !== null}
			data-open={menu !== null || undefined}
			data-active={active || undefined}
			onPointerLeave={() => setSuppressTooltip(false)}
			onBlur={() => setSuppressTooltip(false)}
			onPointerDown={(event) => {
				// Opens on press, as a menu does, not on release; pressing it
				// again while open closes the menu.
				if (event.button !== 0) return;
				event.preventDefault();
				if (menu !== null) {
					setMenu(null);
					return;
				}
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
			<span className={clsx(!bare && styles.label)}>{label}</span>
			{chevron && <Chevron />}
		</button>
	);
	return (
		<>
			{tooltip === undefined ? (
				button
			) : (
				<Tooltip label={tooltip} disabled={menu !== null || suppressTooltip}>
					{button}
				</Tooltip>
			)}
			<ContextMenu
				menu={menu}
				returnFocusRef={buttonRef}
				triggerRef={buttonRef}
				onClose={() => setMenu(null)}
			/>
		</>
	);
};

const Chevron = () => (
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
);
