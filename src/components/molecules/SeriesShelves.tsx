import { Link } from "@tanstack/react-router";
import { type RefObject, useEffect, useRef } from "react";
import type { LibraryBook } from "@/bindings";
import { formatAuthorList } from "@/lib/authors";
import { bookCoverProps } from "@/lib/covers/book-cover";
import { BOOK_GRID } from "@/lib/grid-virtual";
import { bookDomId } from "@/lib/hooks/use-book-grid-interaction";
import { useBookGridLayout } from "@/lib/hooks/use-book-grid-layout";
import {
	type BookActions,
	useBookInteractions,
} from "@/lib/hooks/use-book-interactions";
import { useContentInset } from "@/lib/hooks/use-content-inset";
import type { SeriesShelf } from "@/lib/series-shelves";
import { useCoverThumbsMap } from "@/stores/library/store";
import { BookCover } from "../atoms/BookCover";
import type { BookGridHandle } from "./BookGrid";
import styles from "./SeriesShelves.module.css";

interface SeriesShelvesProps {
	shelves: SeriesShelf[];
	/** Heads each shelf with its series: an author's page does, a series' not. */
	headings: boolean;
	/** The series' id by name, for each shelf's See all. */
	seriesIdOf: (name: string) => number | undefined;
	bookActions: BookActions;
	isSelected: (bookId: LibraryBook["id"], index: number) => boolean;
	handleRef?: RefObject<BookGridHandle | null>;
}

/**
 * Books on shelves by series, each in series order with its number under
 * it, and a slot for each number the library lacks. Shelves are short, so
 * they are drawn whole rather than windowed.
 */
export const SeriesShelves = ({
	shelves,
	headings,
	seriesIdOf,
	bookActions,
	isSelected,
	handleRef,
}: SeriesShelvesProps) => {
	const interactionProps = useBookInteractions(bookActions);
	const wrapperRef = useRef<HTMLDivElement>(null);
	const layout = useBookGridLayout({ wrapperRef });
	useContentInset(wrapperRef, layout.blockWidth);
	const coverThumbs = useCoverThumbsMap();
	const total = shelves.reduce((sum, shelf) => sum + shelf.books.length, 0);

	useEffect(() => {
		if (!handleRef) return;
		handleRef.current = {
			columns: layout.columns,
			scrollToIndex: (index) => {
				const book = shelves.flatMap((shelf) => shelf.books)[index];
				if (book === undefined) return;
				document
					.getElementById(bookDomId(book.id))
					?.scrollIntoView({ block: "nearest" });
			},
		};
		return () => {
			handleRef.current = null;
		};
	}, [handleRef, layout.columns, shelves]);

	let index = 0;
	return (
		<div
			ref={wrapperRef}
			role="presentation"
			className={styles.shelves}
			style={{
				padding: `${BOOK_GRID.padding.top}px ${BOOK_GRID.padding.x}px ${BOOK_GRID.padding.bottom}px`,
			}}
		>
			{shelves.map((shelf) => {
				const seriesId =
					shelf.series === null ? undefined : seriesIdOf(shelf.series);
				return (
					<section
						key={shelf.key}
						role="presentation"
						className={styles.shelf}
						style={{ width: layout.blockWidth }}
					>
						{headings && (
							<div className={styles.heading}>
								<h2 className={styles.name}>
									{shelf.series ?? "Other books"}
									<span className={styles.count}>{shelf.books.length}</span>
								</h2>
								{seriesId !== undefined && (
									<Link
										to="/"
										search={{ series_id: seriesId }}
										className={styles.seeAll}
									>
										See all
									</Link>
								)}
							</div>
						)}
						<div
							role="presentation"
							className={styles.row}
							style={{
								gridTemplateColumns: `repeat(${layout.columns}, ${layout.cellWidth}px)`,
								columnGap: BOOK_GRID.columnGap,
								rowGap: BOOK_GRID.rowGap,
							}}
						>
							{shelf.slots.map((slot) => {
								if (slot.kind === "gap")
									return (
										<div
											key={`gap-${slot.number}`}
											className={styles.cell}
											role="presentation"
										>
											<div className={styles.gap}>
												<span className={styles.gapNumber}>{slot.number}</span>
												<span>Not in your library</span>
											</div>
											<div className={styles.caption} aria-hidden="true">
												<span className={styles.number}>No. {slot.number}</span>
											</div>
										</div>
									);
								const { book } = slot;
								const position = index++;
								const selected = isSelected(book.id, position);
								const authors = formatAuthorList(book.author_list);
								return (
									// biome-ignore lint/a11y/useFocusableInteractive: focus remains on the listbox, which identifies its cursor via aria-activedescendant.
									<div
										key={book.id}
										className={styles.cell}
										data-book-id={book.id}
										id={bookDomId(book.id)}
										role="option"
										aria-selected={selected}
										aria-posinset={position + 1}
										aria-setsize={total}
										aria-label={[
											slot.number === null ? null : `${slot.number}.`,
											book.title,
											authors ? `, ${authors}` : null,
										]
											.filter((part) => part !== null)
											.join(" ")}
									>
										<BookCover
											{...bookCoverProps(book, coverThumbs.get(book.id))}
											{...interactionProps(book, position)}
											selected={selected}
										/>
										<div className={styles.caption} aria-hidden="true">
											{slot.number !== null && (
												<span className={styles.number}>{slot.number}</span>
											)}
											<span className={styles.title}>{book.title}</span>
										</div>
									</div>
								);
							})}
						</div>
					</section>
				);
			})}
		</div>
	);
};
