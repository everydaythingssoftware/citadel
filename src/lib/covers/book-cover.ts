import type { CoverThumbnail, LibraryBook } from "@/bindings";
import { formatAuthorList } from "@/lib/authors";
import { isPdfOnly } from "@/lib/pdf-only";

interface BookCoverPropsOptions {
	/**
	 * Fall back to the full-resolution cover URL while no thumbnail
	 * descriptor has landed. Only for full-cover views; grid tiles keep
	 * showing their ThumbHash/placeholder until the thumbnail arrives.
	 */
	fullCover?: boolean;
}

export const bookCoverProps = (
	book: LibraryBook,
	thumb?: CoverThumbnail,
	{ fullCover = false }: BookCoverPropsOptions = {},
) => ({
	src: thumb?.url ?? (fullCover ? book.cover_image?.url : undefined),
	title: book.title,
	authors: formatAuthorList(book.author_list),
	sizeHint: thumb,
	coverColors: thumb?.cover_colors,
	finished: book.is_read,
	flat: isPdfOnly(book.file_list),
});
