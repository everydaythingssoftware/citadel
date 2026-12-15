import { UndoGlyph } from "@/components/icons/UndoGlyph";
import styles from "./MobileUndoBar.module.css";

export interface MobileUndoBarProps {
	label: string;
	onUndo: () => void;
	onDismiss: () => void;
}

/** The phone's floating bottom Undo confirmation pill. */
export const MobileUndoBar = ({
	label,
	onUndo,
	onDismiss,
}: MobileUndoBarProps) => (
	<div className={styles.undoBar} role="status" aria-live="polite">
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
