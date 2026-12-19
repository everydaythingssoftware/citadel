import type { CSSProperties } from "react";
import { UndoGlyph } from "@/components/icons/UndoGlyph";
import styles from "./MobileUndoBar.module.css";

export interface MobileUndoBarProps {
	label: string;
	/** A phone's floats over the screen; elsewhere over the books, as the selection bar does. */
	phone?: boolean;
	/** The details drawer's width, which the bar centres beside. */
	rightInset?: number;
	onUndo: () => void;
	onDismiss: () => void;
}

/**
 * The floating Undo confirmation: a phone's for every undoable action,
 * elsewhere for those whose effect needs saying where they happened.
 */
export const MobileUndoBar = ({
	label,
	phone = true,
	rightInset = 0,
	onUndo,
	onDismiss,
}: MobileUndoBarProps) => (
	<div
		className={styles.undoBar}
		data-panel={phone ? undefined : true}
		style={
			phone
				? undefined
				: ({ "--bar-right-inset": `${rightInset}px` } as CSSProperties)
		}
		role="status"
		aria-live="polite"
	>
		<span className={styles.undoLabel}>{label}</span>
		<button type="button" className={styles.undoAction} onClick={onUndo}>
			<UndoGlyph />
			Undo
		</button>
		<button
			type="button"
			className={styles.undoDismiss}
			aria-label="Dismiss"
			onClick={onDismiss}
		>
			×
		</button>
	</div>
);
