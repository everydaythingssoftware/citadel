import { type HTMLAttributes, memo } from "react";
import type { CoverThumbnail, LibraryBook } from "@/bindings";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { IconButton } from "@/components/ui";
import { formatAuthorList } from "@/lib/authors";
import { bookCoverProps } from "@/lib/covers/book-cover";
import { formatStoredDate } from "@/lib/dates";
import {
	bookMenuEventBelow,
	bookOptionProps,
} from "@/lib/hooks/use-book-grid-interaction";
import type { BookActions } from "@/lib/hooks/use-book-interactions";
import { BookCover } from "../atoms/BookCover";
import { TruncatedText } from "../atoms/TruncatedText";
import classes from "./BookListRow.module.css";
import { BookSeries } from "./BookSeries";

export interface ListSize {
	coverHeight: number;
	/** The cover's slot: as wide as a typical cover of its height. */
	coverWidth: number;
	rowHeight: number;
}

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
export const BookListRow = memo(function BookListRow({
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
	const added = showAddedDate ? formatStoredDate(book.added_at) : null;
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

interface BookListRowPlaceholderProps {
	size: ListSize;
	/** Keeps the space of the row and draws nothing. */
	invisible?: boolean;
}

/** A list row whose book's page hasn't been fetched yet. */
export const BookListRowPlaceholder = ({
	size,
	invisible = false,
}: BookListRowPlaceholderProps) => (
	<div
		className={classes.listRow}
		aria-hidden="true"
		style={invisible ? { visibility: "hidden" } : undefined}
	>
		<div className={classes.listBook}>
			<div className={classes.listCover}>
				<BookCover loading maxHeight={size.coverHeight} />
			</div>
		</div>
	</div>
);
