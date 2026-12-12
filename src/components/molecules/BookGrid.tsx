import { useVirtualizer } from "@tanstack/react-virtual";
import {
	type CSSProperties,
	type HTMLAttributes,
	memo,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
} from "react";
import type { CoverThumbnail, LibraryBook } from "@/bindings";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { IconButton, LoadingOverlay } from "@/components/ui";
import { formatAuthorList } from "@/lib/authors";
import { formatAddedDate } from "@/lib/book-text";
import { bookCoverProps } from "@/lib/covers/book-cover";
import {
	anchoredScrollOffset,
	BOOK_GRID,
	computeRowCount,
	rowOfIndex,
	rowSlice,
	type ScrollAnchor,
	topRowAnchor,
	visibleBookAnchor,
} from "@/lib/grid-virtual";
import {
	bookMenuEventBelow,
	bookOptionProps,
} from "@/lib/hooks/use-book-grid-interaction";
import { useBookGridLayout } from "@/lib/hooks/use-book-grid-layout";
import {
	type BookActions,
	LONG_PRESS_MS,
	useBookInteractions,
} from "@/lib/hooks/use-book-interactions";
import {
	PHONE_EITHER_WAY_QUERY,
	useMediaQuery,
} from "@/lib/hooks/use-breakpoint";
import { useCoverThumbsMap } from "@/stores/library/store";
import type { LibraryBookView } from "@/stores/library-view/store";
import { BookCover, COVER_SHELF_HEIGHT } from "../atoms/BookCover";
import { TruncatedText } from "../atoms/TruncatedText";
import classes from "./BookGrid.module.css";
import { BookSeries } from "./BookSeries";

const { columnGap: COLUMN_GAP, rowGap: ROW_GAP, padding: PADDING } = BOOK_GRID;
/** Shared cover height cap; rows self-measure after mount. */
const ESTIMATED_ROW_HEIGHT = COVER_SHELF_HEIGHT;
/**
 * Height/width fallback for covers whose thumbnail (and so real aspect
 * ratio) isn't known yet: classic 2:3 book proportions, matching the
 * unfetched-slot placeholder's `aspect-ratio: 2 / 3`.
 */
const TYPICAL_COVER_RATIO = 1.5;
interface ListSize {
	coverHeight: number;
	/** The cover's slot: as wide as a typical cover of its height. */
	coverWidth: number;
	rowHeight: number;
}
const listSize = ({
	coverHeight,
	padding,
}: {
	coverHeight: number;
	/** Above and below the cover. */
	padding: number;
}): ListSize => ({
	coverHeight,
	coverWidth: Math.round(coverHeight / TYPICAL_COVER_RATIO),
	rowHeight: coverHeight + 2 * padding,
});
const LIST_SIZE = listSize({ coverHeight: 96, padding: 8 });
/** On a phone: two-thirds the size, and the authors alone (no series). */
const COMPACT_LIST_SIZE = listSize({ coverHeight: 64, padding: 6 });
/** Wide enough for a long title beside its date, as a Finder list's columns are. */
const LIST_MAX_WIDTH = 960;
// Rows pre-mounted beyond the viewport on each side. Cells are cheap since
// covers became 300px thumbnails with reserved boxes, so a deep overscan
// (~1.5 viewports each way) buys fling-scroll headroom. Deep overscan taxes
// update paths instead (every mounted card re-renders on a result-set swap),
// so don't raise it past where fling tests stop improving.
const OVERSCAN_ROWS = 10;

type CoverThumbs = ReturnType<typeof useCoverThumbsMap>;

/** What every cell is drawn from, whichever the layout. */
interface CellContext {
	setSize: number;
	coverThumbs: CoverThumbs;
	isSelected: BookGridProps["isSelected"];
	interactionProps: ReturnType<typeof useBookInteractions>;
	menuBookId: LibraryBook["id"] | undefined;
	onContextMenu: BookActions["onContextMenu"];
	showAddedDate: boolean;
	list: ListSize;
	compactList: boolean;
}

interface CellProps {
	/** Undefined while its page is unfetched: a placeholder. */
	book: LibraryBook | undefined;
	index: number;
	cells: CellContext;
}

/**
 * How the windowed rows are laid out: a shelf of covers per row, or one
 * book per row. Everything else about the virtualized list is shared.
 */
interface RowModel {
	columns: number;
	/** Between rows. */
	gap: number;
	/** Changes whenever row heights do: rows keyed by it start over. */
	sizeKey: string;
	estimateRowHeight: (rowIndex: number) => number;
	/** Rows measure themselves after mount, rather than being a set height. */
	measured: boolean;
	/** A change of columns keeps the top book in place. */
	followsWidth: boolean;
	/** The block of rows, inside the padded wrapper. */
	blockStyle: CSSProperties;
	rowClassName?: string;
	rowStyle: CSSProperties;
	Cell: (props: CellProps) => ReactNode;
}

/** What the keyboard needs of the windowed grid (use-library-keymap). */
export interface BookGridHandle {
	columns: number;
	/** Scrolls the shelf row holding this flat book index into view. */
	scrollToIndex(index: number): void;
	/** How many whole rows fit in the viewport: a page key's move. */
	rowsPerPage(): number;
}

/** The inclusive flat-index range of books near the viewport. */
export type VisibleRangeChange = (startIndex: number, endIndex: number) => void;

interface BookGridProps {
	loading: boolean;
	view?: LibraryBookView;
	/** List rows show each book's added date (when sorted by it). */
	showAddedDate?: boolean;
	menuBookId?: LibraryBook["id"];
	/** The selection cursor's index, kept in place when the view switches. */
	cursor?: number;
	/**
	 * Indexed array of the filtered library: length is the total match
	 * count, `undefined` entries are books whose page has not been fetched
	 * yet (they render as placeholders).
	 */
	bookList: (LibraryBook | undefined)[];
	/** Press, right-click and drag on a cover. */
	bookActions: BookActions;
	/** Membership in the selection, by id (and index, for pending slots). */
	isSelected: (bookId: LibraryBook["id"], index: number) => boolean;
	/** The page-owned scroll region the virtualizer windows against. */
	scrollElementRef: RefObject<HTMLElement | null>;
	/** Where the scroll region starts when the grid mounts. */
	initialScrollOffset?: number;
	/**
	 * Changes when a different result set is shown. Row heights measured for
	 * the previous set no longer apply, so they are dropped and re-estimated.
	 */
	resultKey?: string;
	/**
	 * Receives the grid's column count and a way to reach rows that are not
	 * mounted, for keyboard selection.
	 */
	handleRef?: RefObject<BookGridHandle | null>;
	/**
	 * Fires when the rendered (viewport + overscan) flat-index range moves,
	 * so the owner can page the covered books in (ensureBookRange).
	 */
	onVisibleRangeChange?: VisibleRangeChange;
}

export const BookGrid = ({
	loading,
	view = "grid",
	showAddedDate = false,
	menuBookId,
	cursor = -1,
	bookList: books,
	bookActions,
	isSelected,
	scrollElementRef,
	initialScrollOffset,
	resultKey,
	handleRef,
	onVisibleRangeChange,
}: BookGridProps) => {
	const listView = view === "list";
	const interactionProps = useBookInteractions(bookActions);
	const wrapperRef = useRef<HTMLDivElement>(null);
	// The top row's first book, noted just before the columns change, so the
	// new layout can put its row back where it was (see the effect below).
	const anchorRef = useRef<ScrollAnchor | null>(null);
	const noteAnchorRef = useRef<
		((viewSwitch?: { selectedIndex: number }) => void) | null
	>(null);
	// A view switch keeps the selected book where it was: noted now, in the
	// render that switches, while the old rows are still laid out.
	const shownViewRef = useRef(view);
	if (shownViewRef.current !== view) {
		shownViewRef.current = view;
		noteAnchorRef.current?.({ selectedIndex: cursor });
	}
	const layout = useBookGridLayout({
		wrapperRef,
		onWillRelayout: () => {
			if (rows.followsWidth) noteAnchorRef.current?.();
		},
	});

	const coverThumbs = useCoverThumbsMap();
	const compactList = useMediaQuery(PHONE_EITHER_WAY_QUERY);
	const list = compactList ? COMPACT_LIST_SIZE : LIST_SIZE;
	const rows = useMemo(
		() =>
			listView
				? listRows(list)
				: gridRows({
						columns: layout.columns,
						cellWidth: layout.cellWidth,
						blockWidth: layout.blockWidth,
						books,
						coverThumbs,
					}),
		[listView, list, layout, books, coverThumbs],
	);
	const { columns } = rows;

	// Rows are keyed by layout as well as index: a new column count regroups
	// every row, so sizes measured for the old rows must not carry over, and
	// the exact estimates take their place without a measure-then-correct.
	const getRowKey = useCallback(
		(rowIndex: number) => `${rows.sizeKey}:${rowIndex}`,
		[rows.sizeKey],
	);

	const virtualizer = useVirtualizer({
		count: computeRowCount(books.length, columns),
		getScrollElement: () => scrollElementRef.current,
		estimateSize: rows.estimateRowHeight,
		getItemKey: getRowKey,
		gap: rows.gap,
		overscan: OVERSCAN_ROWS,
		// Rows start below the wrapper's top padding inside the scroll region.
		scrollMargin: PADDING.top,
		initialOffset: initialScrollOffset,
	});

	const measuredForRef = useRef(resultKey);
	useLayoutEffect(() => {
		if (measuredForRef.current === resultKey) return;
		measuredForRef.current = resultKey;
		virtualizer.measure();
	}, [resultKey, virtualizer]);

	// Keep the top-left book in view when the columns change (a window
	// resize, a drag of the sidebar's edge): note the top row's first book
	// and its distance from the viewport's top while the old rows are still
	// laid out, then scroll its new row to the same distance before the
	// frame paints. A view switch anchors the selected book instead while it
	// is on screen, or else puts the top book at the top, so a shorter row
	// cannot land above the viewport.
	noteAnchorRef.current = (viewSwitch) => {
		const element = scrollElementRef.current;
		if (!element) {
			anchorRef.current = null;
			return;
		}
		const rows = virtualizer.measurementsCache;
		const selected =
			viewSwitch === undefined
				? null
				: visibleBookAnchor({
						rows,
						columns,
						bookIndex: viewSwitch.selectedIndex,
						scrollOffset: element.scrollTop,
						viewportHeight: element.clientHeight,
					});
		const top = topRowAnchor({
			rows,
			columns,
			scrollOffset: element.scrollTop,
		});
		anchorRef.current =
			selected ??
			(top && viewSwitch !== undefined ? { ...top, rowOffset: 0 } : top);
	};
	const [, renderAgain] = useReducer((count: number) => count + 1, 0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the layout changes, after the virtualizer has taken the new rows.
	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		anchorRef.current = null;
		const element = scrollElementRef.current;
		if (anchor === null || !element) return;
		element.scrollTop = anchoredScrollOffset({
			anchor,
			rows: virtualizer.measurementsCache,
			columns,
			maxOffset: element.scrollHeight - element.clientHeight,
		});
		virtualizer.scrollOffset = element.scrollTop;
		renderAgain();
	}, [rows.sizeKey]);

	// Once a row scrolls in, the selected card mounts and renders its
	// selection ring from props.
	useEffect(() => {
		if (!handleRef) return;
		handleRef.current = {
			columns,
			scrollToIndex: (index) =>
				virtualizer.scrollToIndex(rowOfIndex(index, columns), {
					align: "auto",
				}),
			rowsPerPage: () => {
				const element = scrollElementRef.current;
				const row = virtualizer.measurementsCache[0];
				if (!element || row === undefined) return 1;
				const pitch = row.end - row.start + rows.gap;
				return Math.max(1, Math.floor(element.clientHeight / pitch));
			},
		};
		return () => {
			handleRef.current = null;
		};
	}, [handleRef, virtualizer, columns, rows.gap, scrollElementRef]);

	// Report the rendered row window (includes overscan) as a flat-index
	// range so unfetched pages covering it can load.
	const virtualRows = virtualizer.getVirtualItems();
	const firstRow = virtualRows[0]?.index;
	const lastRow = virtualRows[virtualRows.length - 1]?.index;
	useEffect(() => {
		if (!onVisibleRangeChange) return;
		if (firstRow === undefined || lastRow === undefined) return;
		const start = rowSlice(firstRow, columns, books.length).start;
		const end = rowSlice(lastRow, columns, books.length).end - 1;
		if (end < start) return;
		onVisibleRangeChange(start, end);
	}, [onVisibleRangeChange, firstRow, lastRow, columns, books.length]);

	const cells: CellContext = {
		setSize: books.length,
		coverThumbs,
		isSelected,
		interactionProps,
		menuBookId,
		onContextMenu: bookActions.onContextMenu,
		showAddedDate,
		list,
		compactList,
	};

	return (
		<div
			ref={wrapperRef}
			role="presentation"
			style={{
				// LoadingOverlay covers the nearest position: relative ancestor.
				position: "relative",
				padding: `${PADDING.top}px ${PADDING.x}px ${PADDING.bottom}px`,
			}}
		>
			<LoadingOverlay visible={loading} />
			<div
				role="presentation"
				style={
					{
						position: "relative",
						height: virtualizer.getTotalSize(),
						marginInline: "auto",
						"--long-press-ms": `${LONG_PRESS_MS}ms`,
						...rows.blockStyle,
					} as CSSProperties
				}
			>
				{virtualRows.map((virtualRow) => {
					const { start, end } = rowSlice(
						virtualRow.index,
						columns,
						books.length,
					);
					return (
						<div
							key={virtualRow.key}
							ref={rows.measured ? virtualizer.measureElement : undefined}
							data-index={virtualRow.index}
							data-books-grid
							role="presentation"
							className={rows.rowClassName}
							style={{
								position: "absolute",
								top: 0,
								left: 0,
								width: "100%",
								transform: `translateY(${virtualRow.start - PADDING.top}px)`,
								...rows.rowStyle,
							}}
						>
							{books.slice(start, end).map((book, offset) => (
								<rows.Cell
									key={book?.id ?? `placeholder-${start + offset}`}
									book={book}
									index={start + offset}
									cells={cells}
								/>
							))}
						</div>
					);
				})}
			</div>
		</div>
	);
};

/** Shelves of covers, centred, each as tall as its tallest cover. */
const gridRows = ({
	columns,
	cellWidth,
	blockWidth,
	books,
	coverThumbs,
}: {
	columns: number;
	cellWidth: number;
	blockWidth: number;
	books: readonly (LibraryBook | undefined)[];
	coverThumbs: CoverThumbs;
}): RowModel => ({
	columns,
	gap: ROW_GAP,
	sizeKey: `${columns}x${cellWidth}`,
	// Exact row heights up front: a row is as tall as its tallest cover, and
	// cover aspect ratios are known before mount (the thumbnail index loads
	// at library open). A wrong estimate isn't cosmetic — when a row mounts
	// above the viewport during upward scrolling, the measure-then-correct
	// delta shifts the whole shelf for a frame.
	estimateRowHeight: (rowIndex) => {
		const { start, end } = rowSlice(rowIndex, columns, books.length);
		let tallest = 0;
		for (let index = start; index < end; index++) {
			const book = books[index];
			const thumb = book !== undefined ? coverThumbs.get(book.id) : undefined;
			// Unknown ratio = a placeholder (unfetched slot or placeholder
			// art), as wide as the cell at the typical 2:3.
			const ratio =
				thumb !== undefined ? thumb.height / thumb.width : TYPICAL_COVER_RATIO;
			tallest = Math.max(
				tallest,
				Math.min(cellWidth * ratio, ESTIMATED_ROW_HEIGHT),
			);
		}
		return tallest > 0 ? Math.round(tallest) : ESTIMATED_ROW_HEIGHT;
	},
	measured: true,
	followsWidth: true,
	// The block of columns, centred: a sidebar toggle only slides it.
	blockStyle: { width: blockWidth },
	rowStyle: {
		display: "grid",
		gridTemplateColumns: `repeat(${columns}, ${cellWidth}px)`,
		columnGap: COLUMN_GAP,
	},
	Cell: GridCell,
});

/** One book per row, every row the same height. */
const listRows = (size: ListSize): RowModel => ({
	columns: 1,
	gap: 0,
	sizeKey: `list:${size.rowHeight}`,
	estimateRowHeight: () => size.rowHeight,
	measured: false,
	followsWidth: false,
	blockStyle: {
		width: "100%",
		// A wide window doesn't strand a row's date and "…" far from its title.
		maxWidth: LIST_MAX_WIDTH,
		"--list-cover-width": `${size.coverWidth}px`,
	} as CSSProperties,
	rowClassName: classes.listSlot,
	rowStyle: { height: size.rowHeight },
	Cell: ListCell,
});

const GridCell = ({ book, index, cells }: CellProps) => {
	if (book === undefined)
		return (
			<div className={classes.cell} aria-hidden="true">
				<BookCover loading />
			</div>
		);
	const selected = cells.isSelected(book.id, index);
	return (
		<div
			className={classes.cell}
			{...bookOptionProps(book, index, cells.setSize, selected)}
		>
			<BookCover
				{...bookCoverProps(book, cells.coverThumbs.get(book.id))}
				{...cells.interactionProps(book, index)}
				selected={selected}
			/>
		</div>
	);
};

const ListCell = ({ book, index, cells }: CellProps) =>
	book === undefined ? (
		<div className={classes.listRow} aria-hidden="true">
			<div className={classes.listBook}>
				<div className={classes.listCover}>
					<BookCover loading maxHeight={cells.list.coverHeight} />
				</div>
			</div>
		</div>
	) : (
		<BookListRow
			book={book}
			index={index}
			setSize={cells.setSize}
			showAddedDate={cells.showAddedDate}
			size={cells.list}
			compact={cells.compactList}
			thumb={cells.coverThumbs.get(book.id)}
			selected={cells.isSelected(book.id, index)}
			interactions={cells.interactionProps(book, index)}
			menuOpen={cells.menuBookId === book.id}
			onContextMenu={cells.onContextMenu}
		/>
	);

interface BookListRowProps {
	book: LibraryBook;
	index: number;
	setSize: number;
	showAddedDate: boolean;
	size: ListSize;
	/** Phones: no series line, and the title may take two lines. */
	compact: boolean;
	thumb: CoverThumbnail | undefined;
	selected: boolean;
	interactions: HTMLAttributes<HTMLDivElement>;
	menuOpen: boolean;
	onContextMenu: BookActions["onContextMenu"];
}

/**
 * One book in the list: an option of the same listbox the covers are, so
 * both views read alike. The row's actions button is for the pointer; the
 * keyboard and screen readers reach the same menu with Shift+F10.
 */
const BookListRow = memo(function BookListRow({
	book,
	index,
	setSize,
	showAddedDate,
	size,
	compact,
	thumb,
	selected,
	interactions,
	menuOpen,
	onContextMenu,
}: BookListRowProps) {
	const authors = formatAuthorList(book.author_list);
	const added = showAddedDate ? formatAddedDate(book.added_at) : null;
	return (
		<div
			className={classes.listRow}
			{...bookOptionProps(book, index, setSize, selected)}
		>
			<div className={classes.listBook} {...interactions}>
				<div className={classes.listCover}>
					<BookCover
						{...bookCoverProps(book, thumb)}
						// The small check marks a finished book here, not the dimmed cover.
						finished={false}
						seal={book.is_read}
						alt=""
						maxHeight={size.coverHeight}
					/>
				</div>
				<div className={classes.listText}>
					<TruncatedText
						className={classes.listTitle}
						// A phone has room for a long title on two lines, and no hover to show it whole.
						lines={compact ? 2 : 1}
					>
						{book.title}
					</TruncatedText>
					{authors && (
						<TruncatedText className={classes.listByline}>
							{authors}
						</TruncatedText>
					)}
					{!compact && (
						<BookSeries book={book} className={classes.listSeries} inListbox />
					)}
				</div>
				{added !== null && <div className={classes.listMeta}>{added}</div>}
			</div>
			<div className={classes.listActions} aria-hidden="true">
				<IconButton
					aria-label={`Actions for ${book.title}`}
					data-menu-anchor=""
					active={menuOpen}
					tabIndex={-1}
					onClick={(event) => {
						const opened = bookMenuEventBelow(book.id, () =>
							event.preventDefault(),
						);
						if (opened.isSome) onContextMenu(opened.value, index, book);
					}}
				>
					<F7Ellipsis aria-hidden="true" />
				</IconButton>
			</div>
		</div>
	);
});
