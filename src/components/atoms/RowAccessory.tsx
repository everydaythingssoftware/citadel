import type { ReactNode } from "react";
import styles from "./RowAccessory.module.css";

interface RowSlotProps {
	children: ReactNode;
	"aria-hidden"?: boolean;
}

/** A row's one-line title; fades into a `RowAccessory` right after it. */
export const RowLabel = ({ children }: RowSlotProps) => (
	<span className={styles.label}>{children}</span>
);

/** A badge on a row's trailing edge. */
export const RowAccessory = ({ children, ...aria }: RowSlotProps) => (
	<span className={styles.accessory} {...aria}>
		{children}
	</span>
);
