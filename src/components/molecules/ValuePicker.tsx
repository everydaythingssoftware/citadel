import type { ReactNode } from "react";
import type { PickerRow } from "@/lib/filter-menu";
import type { ValuePickerModel } from "@/lib/hooks/use-value-picker";
import styles from "./ValuePicker.module.css";

interface ValuePickerProps {
	picker: ValuePickerModel;
	/** Above the field, e.g. Back to every field in the Filter menu. */
	header?: ReactNode;
	/** The field takes the keyboard as the picker opens. */
	autoFocus?: boolean;
}

const Tick = ({ on, single }: { on: boolean; single: boolean }) => (
	<span
		className={styles.tick}
		data-on={on || undefined}
		data-single={single || undefined}
		aria-hidden="true"
	>
		{on && (
			<svg
				width="10"
				height="10"
				viewBox="0 0 10 10"
				fill="none"
				aria-hidden="true"
			>
				<path
					d="M1.8 5.2L4 7.4L8.2 2.6"
					stroke="currentColor"
					strokeWidth="1.8"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			</svg>
		)}
	</span>
);

/**
 * A field's values to tick, with a field to narrow them: the ones ticked
 * as it opened first, a divider, then the rest. Each tick applies at once
 * and the picker stays open.
 */
export const ValuePicker = ({
	picker,
	header,
	autoFocus = true,
}: ValuePickerProps) => {
	const row = (entry: PickerRow, index: number) => (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the field above takes the keys (aria-activedescendant).
		<div
			key={entry.key}
			id={picker.rowId(index)}
			role="option"
			aria-selected={entry.ticked}
			tabIndex={-1}
			className={styles.row}
			data-highlighted={picker.highlighted === index || undefined}
			// Keeps the field focused, so typing carries on after a click.
			onMouseDown={(event) => event.preventDefault()}
			onMouseMove={() => {
				if (picker.highlighted !== index) picker.setHighlighted(index);
			}}
			onClick={(event) => picker.toggle(entry.value, event.shiftKey)}
		>
			<Tick on={entry.ticked} single={picker.single} />
			<span className={styles.label}>{entry.label}</span>
		</div>
	);
	const { pinned, rest, more } = picker.rows;
	const noun = picker.label.toLowerCase();
	const find = `Find ${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
	return (
		<div className={styles.picker}>
			{header}
			<input
				className={styles.field}
				type="search"
				// biome-ignore lint/a11y/noAutofocus: a picker opened for typing, as a menu's search is.
				autoFocus={autoFocus}
				placeholder={find}
				aria-label={find}
				role="combobox"
				aria-expanded
				aria-controls={picker.listId}
				aria-autocomplete="list"
				aria-activedescendant={
					picker.highlighted === null
						? undefined
						: picker.rowId(picker.highlighted)
				}
				value={picker.query}
				onChange={(event) => picker.setQuery(event.currentTarget.value)}
				onKeyDown={picker.onKeyDown}
			/>
			<div
				id={picker.listId}
				role="listbox"
				aria-label={picker.label}
				aria-multiselectable={!picker.single}
				aria-busy={picker.loading || undefined}
				className={styles.list}
			>
				{pinned.map(row)}
				{pinned.length > 0 && rest.length > 0 && (
					<hr className={styles.divider} />
				)}
				{rest.map((entry, index) => row(entry, pinned.length + index))}
				{pinned.length === 0 &&
					rest.length === 0 &&
					(picker.loading ? (
						<div
							className={styles.loading}
							role="status"
							aria-label="Loading values"
						/>
					) : (
						<div className={styles.empty}>No matches</div>
					))}
				{more && <div className={styles.empty}>Type to find more</div>}
			</div>
		</div>
	);
};
