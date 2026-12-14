import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import { useMemo, useState } from "react";

import { SearchField } from "@/components/ui";
import type { PlaceLink } from "@/lib/book-page";
import { useListRowReturn } from "@/lib/hooks/use-list-return";
import { useVirtualListRows } from "@/lib/hooks/use-virtual-list-rows";
import { LIST_ROW_OPENED, type LinkClick } from "@/lib/list-return";
import styles from "./NamedCountList.module.css";

/** A named library entity with its linked-book count. */
export interface NamedCount {
	id: number;
	name: string;
	book_count: number;
}

// A row's height, as the shared list styles make it: 6px of padding, a line
// and its hairline.
const ROW_HEIGHT = 40;

interface NamedCountListProps<T extends NamedCount> {
	/** Rows, already sorted by name. */
	items: T[];
	/**
	 * Names the page's `data-{kind}-header` / `data-{kind}-footer` hooks,
	 * which the list regression tooling (tools/testing) looks for.
	 */
	kind: string;
	/** Singular and plural nouns, e.g. ["tag", "tags"]. */
	noun: readonly [one: string, many: string];
	/** Where a row links to: the page of this entry's books (`placeLink`). */
	toLink: (item: T) => PlaceLink;
}

/**
 * A searchable, virtualized "name | book count" list that links each row to
 * the page of that entry's books. Backs the Series, Tags and Publishers
 * pages.
 */
export const NamedCountList = <T extends NamedCount>({
	items,
	kind,
	noun,
	toLink,
}: NamedCountListProps<T>) => {
	const [searchTerm, setSearchTerm] = useState("");
	const [one, many] = noun;

	const filteredItems = useMemo(() => {
		const lowerSearch = searchTerm.toLowerCase();
		return items.filter(({ name }) => name.toLowerCase().includes(lowerSearch));
	}, [items, searchTerm]);

	const countNoun = (count: number) => (count === 1 ? one : many);

	return (
		<div className={styles.page}>
			<div className={styles.filterBar}>
				<SearchField
					placeholder={`Search ${many}`}
					aria-label={`Search ${many}`}
					value={searchTerm}
					onChange={(event) => setSearchTerm(event.currentTarget.value)}
					className={styles.searchInput}
				/>
			</div>

			<div
				{...{ [`data-${kind}-header`]: "" }}
				className={clsx(styles.headerRow, styles.grid)}
			>
				<span className={styles.columnLabel}>Name</span>
				<span className={clsx(styles.columnLabel, styles.columnLabelRight)}>
					Books
				</span>
			</div>

			<NamedCountRows items={filteredItems} toLink={toLink} />

			<div {...{ [`data-${kind}-footer`]: "" }} className={styles.footer}>
				<span className={styles.footerText}>
					{filteredItems.length === items.length
						? `${items.length} ${countNoun(items.length)}`
						: `${filteredItems.length} of ${items.length} ${countNoun(items.length)}`}
				</span>
			</div>
		</div>
	);
};

interface NamedCountRowsProps<T extends NamedCount> {
	items: T[];
	toLink: (item: T) => PlaceLink;
}

const NamedCountRows = <T extends NamedCount>({
	items,
	toLink,
}: NamedCountRowsProps<T>) => {
	const { rowsRef, virtualizer, scrollMargin } = useVirtualListRows(
		items,
		ROW_HEIGHT,
	);
	// The row whose books are open before coming Back is marked current.
	const { currentRowId, noteRowOpened } = useListRowReturn();

	return (
		<div
			ref={rowsRef}
			className={styles.rows}
			style={{ position: "relative", height: virtualizer.getTotalSize() }}
		>
			{virtualizer.getVirtualItems().map((virtualRow) => {
				const item = items[virtualRow.index];
				if (!item) return null;
				return (
					<div
						key={virtualRow.key}
						ref={virtualizer.measureElement}
						data-index={virtualRow.index}
						style={{
							position: "absolute",
							top: 0,
							left: 0,
							width: "100%",
							transform: `translateY(${virtualRow.start - scrollMargin}px)`,
						}}
					>
						<NamedCountRow
							item={item}
							link={toLink(item)}
							current={currentRowId === String(item.id)}
							onRowOpened={noteRowOpened}
						/>
					</div>
				);
			})}
		</div>
	);
};

const NamedCountRow = ({
	item,
	link,
	current,
	onRowOpened,
}: {
	item: NamedCount;
	link: PlaceLink;
	/** The row whose books were open before coming Back. */
	current: boolean;
	onRowOpened: (rowId: string | number, click?: LinkClick) => void;
}) => {
	return (
		// The whole row links to the page of this entry's books. The hover
		// background, 40px min-height, and the overlay-link positioning live in
		// styles.css (.ctd-author-row / .ctd-author-row-link).
		<div
			className={clsx("ctd-author-row", styles.row, styles.grid)}
			data-current={current || undefined}
		>
			{/* Real anchor overlaying the row so middle-click / cmd-click /
			    keyboard all work. The count link sits above it (position:
			    relative + zIndex), so it keeps working without stopPropagation. */}
			<Link
				{...link}
				state={LIST_ROW_OPENED}
				className="ctd-author-row-link"
				aria-label={`Show books in ${item.name}`}
				aria-current={current ? "true" : undefined}
				onClick={(event) => onRowOpened(item.id, event)}
			/>

			<span className={styles.cellText}>{item.name}</span>

			<Link
				{...link}
				state={LIST_ROW_OPENED}
				className={styles.countLink}
				onClick={(event) => onRowOpened(item.id, event)}
			>
				{item.book_count}
			</Link>
		</div>
	);
};
