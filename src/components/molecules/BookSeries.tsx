import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import type { LibraryBook } from "@/bindings";
import { seriesLead } from "@/lib/book-text";
import { useSeriesId } from "@/stores/library/store";
import classes from "./BookSeries.module.css";

interface BookSeriesProps {
	book: LibraryBook;
	className?: string;
	/** In a listbox option, which keeps focus: Tab skips the link. */
	inListbox?: boolean;
	/** Off, the series is plain text: a link too small to tap in a row that a tap selects. */
	linked?: boolean;
	onFollow?: () => void;
}

/** "Book 2 of Dune", the series a link to the library filtered by it. */
export const BookSeries = ({
	book,
	className,
	inListbox = false,
	linked = true,
	onFollow,
}: BookSeriesProps) => {
	const seriesId = useSeriesId(book.series);
	if (book.series === null) return null;
	return (
		<p className={clsx(classes.series, className)}>
			{seriesLead(book)}
			{linked && seriesId !== undefined ? (
				<Link
					to="/"
					search={{ series_id: seriesId }}
					className={classes.link}
					onClick={onFollow}
					tabIndex={inListbox ? -1 : undefined}
					draggable={inListbox ? false : undefined}
				>
					{book.series}
				</Link>
			) : (
				book.series
			)}
		</p>
	);
};
