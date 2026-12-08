import clsx from "clsx";
import { SearchField } from "@/components/ui";
import type { LibrarySearchModel } from "@/lib/hooks/use-library-search";
import styles from "./LibrarySearch.module.css";

interface LibrarySearchProps {
	search: LibrarySearchModel;
	className?: string;
}

/**
 * The window's search field and what it suggests: places to go to, then
 * filters to add. A chosen place or filter becomes a token in the field.
 */
export const LibrarySearch = ({ search, className }: LibrarySearchProps) => {
	const expanded = search.groups.length > 0;
	return (
		// Focus events bubble from the input and the tokens' buttons: the
		// field counts as focused while either holds it.
		// biome-ignore lint/a11y/noStaticElementInteractions: listens only, no action
		<div
			className={clsx(styles.root, className)}
			onFocus={() => search.onFocusWithin(true)}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget))
					search.onFocusWithin(false);
			}}
		>
			<SearchField
				ref={search.inputRef}
				className={styles.field}
				value={search.value}
				placeholder={search.tokens.length > 0 ? undefined : search.placeholder}
				aria-label="Search the library"
				role="combobox"
				aria-expanded={expanded}
				aria-controls={search.listId}
				aria-autocomplete="list"
				aria-activedescendant={search.activeId}
				tokens={search.tokens}
				onChange={search.onChange}
				onFocus={search.onFocus}
				onBlur={search.onBlur}
				onKeyDown={search.onKeyDown}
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
									<span className={styles.detail}>{row.suggestion.detail}</span>
								</div>
							))}
						</div>
					))}
				</div>
			)}
		</div>
	);
};
