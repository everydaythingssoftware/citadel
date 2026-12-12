import clsx from "clsx";
import styles from "./FinishedSeal.module.css";

export interface FinishedSealProps {
	/** `small` sits on a list row's cover; `large` on the details cover. */
	size?: "small" | "large";
	className?: string;
}

/** The check on a finished book's cover, over its bottom-right corner. */
export const FinishedSeal = ({
	size = "large",
	className,
}: FinishedSealProps) => (
	<span
		className={clsx(styles.seal, className)}
		data-size={size}
		role="img"
		aria-label="Finished"
	>
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<path d="M4.25 8.4 6.9 10.9 11.75 5.6" />
		</svg>
	</span>
);
