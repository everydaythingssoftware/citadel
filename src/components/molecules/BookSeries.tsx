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
	onFollow?: () => void;
}

/** "Book 2 of Dune", the series a link to the page of its books. */
export const BookSeries = ({
	book,
	className,
	inListbox = false,
	onFollow,
}: BookSeriesProps) => {
	const seriesId = useSeriesId(book.series);
	if (book.series === null) return null;
	return (
		<p className={clsx(classes.series, className)}>
			{seriesLead(book)}
			{seriesId !== undefined ? (
				<Link
					to="/series/$seriesId"
					params={{ seriesId: String(seriesId) }}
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
