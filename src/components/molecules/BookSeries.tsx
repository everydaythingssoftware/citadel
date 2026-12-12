import { Link } from "@tanstack/react-router";
import type { MouseEvent, PointerEvent } from "react";
import type { LibraryBook } from "@/bindings";
import { seriesLead } from "@/lib/book-text";
import { useSeriesId } from "@/stores/library/store";

interface BookSeriesProps {
	book: LibraryBook;
	className?: string;
	linkClassName?: string;
	/** Inside something clickable (a list row): the link is its own click, and Tab skips it. */
	nested?: boolean;
	onFollow?: () => void;
}

const keepToLink = (event: MouseEvent | PointerEvent) =>
	event.stopPropagation();

/** "Book 2 of Dune", the series a link to the library filtered by it. */
export const BookSeries = ({
	book,
	className,
	linkClassName,
	nested = false,
	onFollow,
}: BookSeriesProps) => {
	const seriesId = useSeriesId(book.series);
	if (book.series === null) return null;
	return (
		<p className={className}>
			{seriesLead(book)}
			{seriesId !== undefined ? (
				<Link
					to="/"
					search={{ series_id: seriesId }}
					className={linkClassName}
					onClick={(event) => {
						if (nested) keepToLink(event);
						onFollow?.();
					}}
					{...(nested && {
						tabIndex: -1,
						draggable: false,
						onPointerDown: keepToLink,
					})}
				>
					{book.series}
				</Link>
			) : (
				book.series
			)}
		</p>
	);
};
