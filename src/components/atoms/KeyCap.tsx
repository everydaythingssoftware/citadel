import clsx from "clsx";
import styles from "./KeyCap.module.css";

export const KEY_CAP_SIZE = {
	regular: "regular",
	small: "small",
} as const;
type TKeyCapSize = (typeof KEY_CAP_SIZE)[keyof typeof KEY_CAP_SIZE];

interface KeyCapProps {
	/** The chord as this platform writes it ("⌘1", "Ctrl+1"). */
	label: string;
	size?: TKeyCapSize;
	className?: string;
}

export const KeyCap = ({
	label,
	size = KEY_CAP_SIZE.regular,
	className,
}: KeyCapProps) => (
	<kbd className={clsx(styles.key, styles[size], className)}>{label}</kbd>
);
