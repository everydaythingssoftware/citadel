import type { CSSProperties } from "react";
import type { CoverColors, LibraryBook } from "@/bindings";
import { selectByStringHash } from "@/lib/hash-string";
import { thumbHashToDataURL } from "@/lib/thumbhash";

/** The bundled paintings a book without a cover can be given. */
export const PLACEHOLDER_ARTWORK_COUNT = 5;

/** Which bundled painting (0..4) a book's title picks for its placeholder cover. */
export const placeholderArtworkIndex = (
	book: Pick<LibraryBook, "title"> | string,
): number => {
	const title = typeof book === "string" ? book : book.title;
	return selectByStringHash(
		Array.from({ length: PLACEHOLDER_ARTWORK_COUNT }, (_, index) => index),
		title,
	);
};

/**
 * What a grid cover paints behind its image until the image arrives: the
 * cover's ThumbHash, else a flat wash of its main colour, else nothing (the
 * cell keeps its usual look).
 */
export const coverPlaceholder = (
	colors: CoverColors | null | undefined,
): CSSProperties | undefined => {
	if (colors?.thumbhash) {
		try {
			return {
				backgroundImage: `url("${thumbHashToDataURL(colors.thumbhash)}")`,
				backgroundSize: "100% 100%",
			};
		} catch {
			// Not a hash we can read; fall back to the colour.
		}
	}
	const dominant = colors?.palette?.dominant;
	if (!dominant) return undefined;
	return {
		backgroundColor: `oklab(${(dominant.l * 100).toFixed(1)}% ${dominant.a.toFixed(3)} ${dominant.b.toFixed(3)})`,
	};
};
