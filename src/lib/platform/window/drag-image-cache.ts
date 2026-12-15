/**
 * Drag images made ahead of the drag: composing one (decoding covers,
 * fanning them, encoding a PNG) takes a few frames, which the pointer
 * would otherwise spend dragging nothing. The grid asks for the image when
 * a book is pressed; the drag that follows finds it made, or in the
 * making. Keyed by what is drawn, so a changed selection draws afresh.
 */
export interface DragImageRequest {
	covers: readonly string[];
	count: number;
	width: number;
	scale: number;
}

export const dragImageKey = ({
	covers,
	count,
	width,
	scale,
}: DragImageRequest): string =>
	JSON.stringify([covers, count, Math.round(width), scale]);

/** The last few images asked for, oldest first out. */
export const createDragImageCache = <TImage>(
	make: (request: DragImageRequest) => Promise<TImage>,
	limit = 4,
) => {
	const made = new Map<string, Promise<TImage>>();
	return (request: DragImageRequest): Promise<TImage> => {
		const key = dragImageKey(request);
		const known = made.get(key);
		if (known !== undefined) {
			made.delete(key);
			made.set(key, known);
			return known;
		}
		const image = make(request);
		made.set(key, image);
		// A failed image is asked for again next time.
		image.catch(() => made.delete(key));
		while (made.size > limit) {
			const oldest = made.keys().next().value;
			if (oldest === undefined) break;
			made.delete(oldest);
		}
		return image;
	};
};
