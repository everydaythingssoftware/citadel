import clsx from "clsx";
import { useEffect, useRef } from "react";
import { SearchField } from "@/components/ui";
import type { LibrarySearchModel } from "@/lib/hooks/use-library-search";
import styles from "./LibrarySearch.module.css";

interface LibrarySearchProps {
	search: LibrarySearchModel;
	/** "Find…": short, so it never truncates. */
	placeholder: string;
	className?: string;
}

/**
 * The page's find field and what it suggests: places to go to, then
 * filters to add. A chosen filter becomes a chip beside the field.
 */
export const LibrarySearch = ({
	search,
	placeholder,
	className,
}: LibrarySearchProps) => {
	const rootRef = useRef<HTMLDivElement>(null);
	const expanded = search.groups.length > 0;
	const close = search.onBlur;
	useEffect(() => {
		const root = rootRef.current;
		if (root === null) return;
		const onPointerDown = (event: PointerEvent) => {
			if (event.target instanceof Node && root.contains(event.target)) return;
			close();
		};
		const onFocusOut = (event: FocusEvent) => {
			const next = event.relatedTarget;
			if (next instanceof Node && root.contains(next)) return;
			close();
		};
		document.addEventListener("pointerdown", onPointerDown, true);
		root.addEventListener("focusout", onFocusOut);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown, true);
			root.removeEventListener("focusout", onFocusOut);
		};
	}, [close]);
	return (
		<div ref={rootRef} className={clsx(styles.root, className)}>
			<SearchField
				ref={search.inputRef}
				className={styles.field}
				value={search.value}
				placeholder={placeholder}
				aria-label="Find"
				role="combobox"
				aria-expanded={expanded}
				aria-controls={search.listId}
				aria-autocomplete="list"
				aria-activedescendant={search.activeId}
				onChange={search.onChange}
				onFocus={search.onFocus}
				onKeyDown={search.onKeyDown}
				onClear={search.clear}
			/>
			{expanded && (
				<div
					id={search.listId}
					role="listbox"
					aria-label="Suggestions"
					className={styles.suggestions}
				>
					{search.groups.map((group) => (
						// biome-ignore lint/a11y/useSemanticElements: a listbox's option groups, not a form's fieldset.
						<div key={group.heading} role="group" aria-label={group.heading}>
							<div className={styles.heading} aria-hidden="true">
								{group.heading}
							</div>
							{group.rows.map((row) => (
								// biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection happens on the combobox input.
								<div
									key={row.id}
									id={row.id}
									role="option"
									aria-selected={row.highlighted}
									tabIndex={-1}
									className={styles.row}
									data-highlighted={row.highlighted || undefined}
									// Keeps the field focused, so the choice lands as a token.
									onMouseDown={(event) => event.preventDefault()}
									onClick={row.onChoose}
								>
									<span className={styles.label}>{row.suggestion.label}</span>
								</div>
							))}
						</div>
					))}
				</div>
			)}
		</div>
	);
};
