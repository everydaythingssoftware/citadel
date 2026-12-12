import clsx from "clsx";
import type { PointerEvent, ReactNode } from "react";
import styles from "./TruncatedText.module.css";

interface TruncatedTextProps {
	children: ReactNode;
	className?: string;
	/** How many lines it may wrap to before the ellipsis. */
	lines?: 1 | 2;
}

/**
 * Shows an ellipsized element's full text as its tooltip, and none when it
 * all fits, as Finder does for long names. Checked on hover, since the
 * width changes with the window.
 */
const titleWhenTruncated = (event: PointerEvent<HTMLElement>): void => {
	const element = event.currentTarget;
	const truncated =
		element.scrollWidth > element.clientWidth ||
		element.scrollHeight > element.clientHeight;
	element.title = truncated ? (element.textContent ?? "") : "";
};

/** Text cut short at its end to fit, whole in its tooltip when it is. */
export const TruncatedText = ({
	children,
	className,
	lines = 1,
}: TruncatedTextProps) => (
	<div
		className={clsx(styles.text, lines === 2 && styles.twoLines, className)}
		onPointerEnter={titleWhenTruncated}
	>
		{children}
	</div>
);
