import clsx from "clsx";
import styles from "./KeyboardShortcut.module.css";

export const KEYBOARD_SHORTCUT_SIZE = {
	regular: "regular",
	small: "small",
} as const;
type TKeyboardShortcutSize =
	(typeof KEYBOARD_SHORTCUT_SIZE)[keyof typeof KEYBOARD_SHORTCUT_SIZE];

interface KeyboardShortcutProps {
	/** The chord as this platform writes it ("⌘1", "Ctrl+1"). */
	label: string;
	size?: TKeyboardShortcutSize;
	className?: string;
}

export const KeyboardShortcut = ({
	label,
	size = KEYBOARD_SHORTCUT_SIZE.regular,
	className,
}: KeyboardShortcutProps) => (
	<kbd className={clsx(styles.key, styles[size], className)}>{label}</kbd>
);
