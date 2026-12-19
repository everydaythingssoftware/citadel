import clsx from "clsx";
import { useRef, useState } from "react";
import type { ContextMenuEntry, ContextMenuState } from "@/lib/context-menu";
import { ContextMenu } from "./ContextMenu";
import { Spinner } from "./Spinner";
import styles from "./SplitButton.module.css";

export interface SplitButtonProps {
	/** The main action, e.g. "Save". */
	label: string;
	onClick: () => void;
	/** The chevron's accessible name, e.g. "More save options". */
	menuLabel: string;
	/** Read as the menu opens. */
	items: () => ContextMenuEntry[];
	/** The main action's key equivalent, for `aria-keyshortcuts`. */
	keyShortcuts?: string;
	/** A tooltip for the main action, e.g. "Save (⌘S)". */
	title?: string;
	disabled?: boolean;
	/** The action is under way: a spinner leads the label. */
	busy?: boolean;
	className?: string;
}

/**
 * One bordered control in two parts: the action, and a chevron that opens a
 * menu of others. NSComboButton's split style on the Mac, WinUI's
 * SplitButton on Windows.
 */
export const SplitButton = ({
	label,
	onClick,
	menuLabel,
	items,
	keyShortcuts,
	title,
	disabled = false,
	busy = false,
	className,
}: SplitButtonProps) => {
	const groupRef = useRef<HTMLDivElement>(null);
	const chevronRef = useRef<HTMLButtonElement>(null);
	const [menu, setMenu] = useState<ContextMenuState | null>(null);
	const open = () => {
		const rect = groupRef.current?.getBoundingClientRect();
		if (!rect) return;
		setMenu({
			x: rect.left,
			flipX: rect.right,
			y: rect.bottom + 4,
			items: items(),
			label: menuLabel,
		});
	};
	return (
		<>
			{/* biome-ignore lint/a11y/useSemanticElements: one button in two parts, not a form's fieldset. */}
			<div
				ref={groupRef}
				role="group"
				className={clsx(styles.split, className)}
				data-open={menu !== null || undefined}
				data-disabled={disabled || undefined}
				data-busy={busy || undefined}
			>
				<button
					type="button"
					className={styles.main}
					disabled={disabled}
					aria-busy={busy || undefined}
					aria-keyshortcuts={keyShortcuts}
					title={title}
					onClick={onClick}
				>
					{busy && <Spinner size={12} className={styles.spinner} />}
					{label}
				</button>
				<span className={styles.divider} aria-hidden="true" />
				<button
					ref={chevronRef}
					type="button"
					className={styles.chevron}
					disabled={disabled}
					aria-label={menuLabel}
					aria-haspopup="menu"
					aria-expanded={menu !== null}
					onPointerDown={(event) => {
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
					<svg
						width="8"
						height="8"
						viewBox="0 0 10 10"
						fill="none"
						aria-hidden="true"
					>
						<path
							d="m2 3.5 3 3 3-3"
							stroke="currentColor"
							strokeWidth="1.6"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
				</button>
			</div>
			<ContextMenu
				menu={menu}
				returnFocusRef={chevronRef}
				onClose={() => setMenu(null)}
			/>
		</>
	);
};
