import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./Chip.module.css";

export interface ChipProps {
	/** What it filters by, e.g. "Unread" or "French". */
	label: ReactNode;
	/** On: the page shows only what it names. */
	pressed: boolean;
	/** How many books it would leave, shown while it is off. */
	count?: number;
	/** Read aloud in place of the label, e.g. "Tag: Fantasy". */
	accessibleLabel?: string;
	onToggle: () => void;
	className?: string;
}

/**
 * A filter that turns on and off in one click, as a chip in a filter bar:
 * off, it says how many books it would leave; on, it is filled and shows ×.
 * One that would leave no books can't be turned on: it would only empty the
 * page.
 */
export const Chip = ({
	label,
	pressed,
	count,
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
		disabled={!pressed && count === 0}
		onClick={onToggle}
	>
		<span className={styles.label}>{label}</span>
		{pressed ? (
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
		) : (
			count !== undefined && (
				<span className={styles.count}>{count.toLocaleString()}</span>
			)
		)}
	</button>
);
