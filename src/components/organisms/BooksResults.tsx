import type { ReactNode, RefObject } from "react";
import clsx from "clsx";
import type { LibraryBook } from "@/bindings";
import { HiddenByFilters } from "@/components/molecules/HiddenByFilters";
import { BookGrid, type BookGridHandle } from "@/components/molecules/BookGrid";
import { SeriesShelves } from "@/components/molecules/SeriesShelves";
import { sortShowsAddedDate } from "@/lib/books-page-menus";
import { BULK_BAR_MIN } from "@/lib/bulk-actions";
import type { BookGridInteraction } from "@/lib/hooks/use-book-grid-interaction";
import { HEADER_SCROLLER } from "@/lib/hooks/use-header-collapse";
import { scrollRegionAttributes, type TScrollRegion } from "@/lib/navigation";
import type { Option } from "@/lib/option";
import type { HiddenBy } from "@/lib/hidden-by-filters";
import type { LibraryBookSortOrderKey } from "@/lib/platform/settings/types";
import type { SeriesShelf } from "@/lib/series-shelves";
import type { LibraryBookView } from "@/stores/library-view/store";
import styles from "./BooksResults.module.css";

export interface BooksResultsProps {
	showBooks: boolean;
	regionRef: RefObject<HTMLDivElement | null>;
	scrollRegion: TScrollRegion;
	searching: boolean;
	grid: BookGridInteraction;
	books: (LibraryBook | undefined)[];
	view: LibraryBookView;
	sortOrder: LibraryBookSortOrderKey;
	loading: boolean;
	resultKey: string;
	gridStartOffset: number | undefined;
	onVisibleRangeChange: (start: number, end: number) => void;
	handleRef: RefObject<BookGridHandle | null>;
	isSelected: (bookId: LibraryBook["id"], index?: number) => boolean;
	shelves: Option<SeriesShelf[]>;
	listView: boolean;
	authorShelves: boolean;
	seriesIdOf: (name: string) => number | undefined;
	hidden: number;
	hiddenBy: HiddenBy;
	onClearHidden: () => void;
	bulkCount: number;
	emptyState: ReactNode;
}

/**
 * The page's scroll region: the series shelves or the book grid when books
 * show, or the empty/no-match state when none do.
 */
export const BooksResults = ({
	showBooks,
	regionRef,
	scrollRegion,
	searching,
	grid,
	books,
	view,
	sortOrder,
	loading,
	resultKey,
	gridStartOffset,
	onVisibleRangeChange,
	handleRef,
	isSelected,
	shelves,
	listView,
	authorShelves,
	seriesIdOf,
	hidden,
	hiddenBy,
	onClearHidden,
	bulkCount,
	emptyState,
}: BooksResultsProps) => {
	const regionProps = {
		ref: regionRef,
		...scrollRegionAttributes(scrollRegion),
		...HEADER_SCROLLER,
		className: clsx(
			styles.gridArea,
			"ctd-scroller",
			searching && styles.gridAreaSearching,
		),
	};
	const gridFooter = (
		<>
			<HiddenByFilters hidden={hidden} by={hiddenBy} onClear={onClearHidden} />
			{bulkCount >= BULK_BAR_MIN && (
				<div className={styles.barRoom} aria-hidden="true" />
			)}
		</>
	);
	return showBooks ? (
		// The scroll region is the listbox VoiceOver reads, in both views: it
		// keeps focus while arrows move the cursor (aria-activedescendant),
		// since the virtualized books come and go. Its keys live in
		// use-library-keymap.
		<div
			{...regionProps}
			role="listbox"
			aria-label="Books"
			aria-multiselectable
			aria-activedescendant={grid.activeDescendant}
			tabIndex={0}
			onClick={grid.onBackgroundClick}
			onKeyDown={grid.onGridKeyDown}
		>
			{shelves.isSome && !listView ? (
				<SeriesShelves
					shelves={shelves.value}
					headings={authorShelves}
					seriesIdOf={seriesIdOf}
					bookActions={grid.bookActions}
					isSelected={isSelected}
					handleRef={handleRef}
					cursorId={grid.activeDescendant}
				/>
			) : (
				<BookGrid
					view={view}
					showAddedDate={sortShowsAddedDate(sortOrder)}
					menuBookId={grid.menuBookId}
					cursor={grid.cursor}
					bookList={books}
					loading={loading}
					bookActions={grid.bookActions}
					isSelected={isSelected}
					scrollElementRef={regionRef}
					initialScrollOffset={gridStartOffset}
					resultKey={resultKey}
					handleRef={handleRef}
					onVisibleRangeChange={onVisibleRangeChange}
					cursorId={grid.activeDescendant}
					footer={gridFooter}
				/>
			)}
			{shelves.isSome && !listView && gridFooter}
		</div>
	) : (
		<div {...regionProps} tabIndex={-1}>
			{emptyState}
		</div>
	);
};
