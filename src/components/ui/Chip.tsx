import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./Chip.module.css";

export interface ChipProps {
	/** What it filters by, e.g. "Unread" or "French". */
	label: ReactNode;
	/** On: the page shows only what it names. */
	pressed: boolean;
	/** Read aloud in place of the label, e.g. "Tag: Fantasy". */
	accessibleLabel?: string;
	onToggle: () => void;
	className?: string;
}

/**
 * A filter that turns on and off in one click, as a chip in a filter bar:
 * on, it is filled and shows ×.
 */
export const Chip = ({
	label,
	pressed,
	accessibleLabel,
	onToggle,
	className,
}: ChipProps) => (
	<button
		type="button"
		className={clsx(styles.chip, className)}
		aria-pressed={pressed}
		aria-label={accessibleLabel}
		data-pressed={pressed || undefined}
		onClick={onToggle}
	>
		<span className={styles.label}>{label}</span>
		{pressed && (
			<svg
				className={styles.remove}
				width="10"
				height="10"
				viewBox="0 0 10 10"
				aria-hidden="true"
			>
				<path
					d="m2 2 6 6M8 2 2 8"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
				/>
			</svg>
		)}
	</button>
);
