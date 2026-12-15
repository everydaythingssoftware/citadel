import painting1 from "@/assets/1.jpg";
import painting2 from "@/assets/2.jpg";
import painting3 from "@/assets/3.jpg";
import painting4 from "@/assets/4.jpg";
import painting5 from "@/assets/5.jpg";

const PLACEHOLDER_PAINTINGS = [
	painting1,
	painting2,
	painting3,
	painting4,
	painting5,
] as const;

/** Marks a sidebar row books can be dropped on; its value is the shelf id. */
export const SHELF_DROP_ATTRIBUTE = "data-shelf-drop";

/**
 * A drop target's key, as `SHELF_DROP_ATTRIBUTE` holds it: a sidebar row's
 * is its shelf's id; the shelf's "is any of" and "is none of" chips, in its
 * edit mode, have keys of their own, so only the target under the pointer
 * lights up.
 */
const CHIP_KEY_PREFIX = {
	included: "chip:",
	excluded: "chip-none:",
	layerExcluded: "layer-none:",
} as const;

/** What a drop does: books go on the shelf, or are left out of it. */
export const SHELF_DROP = {
	add: "add",
	leaveOut: "leave-out",
} as const;

export type ShelfDropAction = (typeof SHELF_DROP)[keyof typeof SHELF_DROP];

/** The drop key of a shelf's "Book is any of" or "Book is none of" chip. */
export const chipDropKey = (
	shelfId: string,
	kind: keyof typeof CHIP_KEY_PREFIX = "included",
): string => `${CHIP_KEY_PREFIX[kind]}${shelfId}`;

const chipPrefixOf = (key: string): string | undefined =>
	Object.values(CHIP_KEY_PREFIX).find((prefix) => key.startsWith(prefix));

/** The drop key of a shelf's temporary "Exclude" chip (View filters). */
export const layerLeaveOutKey = (shelfId: string): string =>
	`${CHIP_KEY_PREFIX.layerExcluded}${shelfId}`;

/** Whether a drop key leaves books out of a shelf's View filters. */
export const isLayerLeaveOutKey = (key: string): boolean =>
	key.startsWith(CHIP_KEY_PREFIX.layerExcluded);

/**
 * The drop key of the "Book is none of" chip on a page off a shelf: books
 * dropped there are left out of what the page's filters show, for now.
 */
export const PAGE_LEAVE_OUT_KEY = "page-none";

/** The shelf a drop key's books go on, or are left out of. */
export const shelfOfDropKey = (key: string): string =>
	key.slice(chipPrefixOf(key)?.length ?? 0);

/** Whether a drop key is a chip's, which confirms a drop by itself. */
export const isChipDropKey = (key: string): boolean =>
	key === PAGE_LEAVE_OUT_KEY ||
	isLayerLeaveOutKey(key) ||
	chipPrefixOf(key) !== undefined;

/** What dropping books on a drop key's target does. */
export const dropActionOf = (key: string): ShelfDropAction =>
	key === PAGE_LEAVE_OUT_KEY ||
	key.startsWith(CHIP_KEY_PREFIX.excluded) ||
	isLayerLeaveOutKey(key)
		? SHELF_DROP.leaveOut
		: SHELF_DROP.add;

/** The drag data books dragged inside the window carry. */
export const BOOKS_DRAG_TYPE = "application/x-citadel-books";

/** How long a shelf row says it took the books. */
export const SHELF_ACKNOWLEDGE_MS = 1400;

/** Whether a browser drag carries books from the grid. */
export const carriesBooks = (
	types: readonly string[] | DOMStringList,
): boolean => Array.from(types).includes(BOOKS_DRAG_TYPE);

/** The drop key of the target at or around `element`, if any. */
export const shelfDropTargetOf = (element: Element | null): string | null =>
	element
		?.closest(`[${SHELF_DROP_ATTRIBUTE}]`)
		?.getAttribute(SHELF_DROP_ATTRIBUTE) ?? null;

/** Whether `element` is on screen and not covered: a row the eye can see. */
export const inView = (element: Element): boolean => {
	const box = element.getBoundingClientRect();
	if (box.width === 0 || box.height === 0) return false;
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight)
		return false;
	const top = document.elementFromPoint(x, y);
	return top !== null && (top === element || element.contains(top));
};

/** The sidebar row of a shelf, if one is drawn. */
export const shelfRowOf = (shelfId: string): Element | null =>
	document.querySelector(`[${SHELF_DROP_ATTRIBUTE}="${CSS.escape(shelfId)}"]`);

/** Covers a browser drag preview fans out at most. */
const DRAG_PREVIEW_COVERS_MAX = 3;
/** Back covers sit slightly smaller than the front one, as native draws them. */
export const BACK_SHARE = 0.94;
/** Back covers lean out on either side of the upright front cover. */
export const BACK_TILT_DEGREES = 10;
/** How far back covers shift sideways, matching `BACK_SHIFT` in `drag_image.rs`. */
export const BACK_OFFSET_X = 0.5;
/** The front cover sits a touch above the back covers' bottom edge. */
const FRONT_LIFT = 0.06;
const CORNER_RADIUS_PX = 3;
const SHADOW =
	"0 4px 6px rgba(0, 0, 0, 0.28), inset 0 0 0 1px rgba(255, 255, 255, 0.2)";
const BADGE_HEIGHT_PX = 20;

export interface DragPreviewLayout {
	coverWidth: number;
	coverHeight: number;
	paddingX: number;
	paddingTop: number;
	paddingBottom: number;
	previewWidth: number;
	previewHeight: number;
	grip: { x: number; y: number };
}

/** The preview box's geometry, its front cover centered under the grip. */
export const dragPreviewLayout = (width = 48): DragPreviewLayout => {
	const coverWidth = Math.round(width);
	const coverHeight = Math.round(width * 1.5);
	const paddingX = Math.ceil(coverWidth * 0.72) + 12;
	const paddingTop = 14;
	const paddingBottom = Math.ceil(coverWidth * 0.14) + 12;
	const previewWidth = coverWidth + paddingX * 2;
	const previewHeight = coverHeight + paddingTop + paddingBottom;
	return {
		coverWidth,
		coverHeight,
		paddingX,
		paddingTop,
		paddingBottom,
		previewWidth,
		previewHeight,
		grip: {
			x: Math.round(previewWidth / 2),
			y: Math.round(paddingTop + coverHeight / 2),
		},
	};
};

/** Where the pointer holds a preview: the front cover's middle, as macOS does. */
export const dragPreviewGrip = (width: number) => dragPreviewLayout(width).grip;

const fanAngles = (count: number): readonly number[] =>
	count >= 3
		? [0, -BACK_TILT_DEGREES, BACK_TILT_DEGREES]
		: count === 2
			? [0, -BACK_TILT_DEGREES]
			: [0];

const fanOffsets = (count: number): readonly number[] =>
	count >= 3
		? [0, -BACK_OFFSET_X, BACK_OFFSET_X]
		: count === 2
			? [0, -BACK_OFFSET_X]
			: [0];

export interface DragPreviewSlot {
	src: string | null;
	angle: number;
	offsetX: number;
	scale: number;
	zIndex: number;
}

const previewCoverSrc = (cover: string | null | undefined): string | null => {
	if (typeof cover !== "string") return null;
	const trimmed = cover.trim();
	if (trimmed.length === 0) return null;
	if (trimmed.startsWith("placeholder:")) {
		const raw = Number.parseInt(trimmed.slice("placeholder:".length), 10);
		if (Number.isFinite(raw) && raw >= 0) {
			return PLACEHOLDER_PAINTINGS[raw % PLACEHOLDER_PAINTINGS.length] ?? null;
		}
		return null;
	}
	return cover;
};

const asCoverList = (
	covers: readonly (string | null | undefined)[] | string | null | undefined,
): readonly (string | null | undefined)[] =>
	typeof covers === "string" || covers === null || covers === undefined
		? [covers]
		: covers;

/** Up to three covers, front first, fanned with their tilt and side shift. */
export const dragPreviewSlots = (
	covers: readonly (string | null | undefined)[] | string | null | undefined,
): DragPreviewSlot[] => {
	const picked = asCoverList(covers).slice(0, DRAG_PREVIEW_COVERS_MAX);
	const slots = picked.length === 0 ? [null] : picked;
	const count = slots.length;
	const angles = fanAngles(count);
	const offsets = fanOffsets(count);
	return slots.map((cover, index) => ({
		src: previewCoverSrc(cover),
		angle: angles[index] ?? 0,
		offsetX: offsets[index] ?? 0,
		scale: index === 0 ? 1 : BACK_SHARE,
		zIndex: count - index,
	}));
};

/**
 * The picture under the pointer while books are dragged: up to three
 * covers fanned behind one another, `width` pixels wide (half its size in
 * the grid), with a count badge when there are several. Built off screen
 * for setDragImage, which copies it at once.
 */
export const dragPreview = (
	covers: readonly (string | null | undefined)[] | string | null | undefined,
	count: number,
	width = 48,
): HTMLElement => {
	const layout = dragPreviewLayout(width);
	const slots = dragPreviewSlots(covers);
	const preview = document.createElement("div");
	preview.setAttribute("data-books-drag-preview", "");
	Object.assign(preview.style, {
		position: "fixed",
		top: "-1000px",
		left: "-1000px",
		width: `${layout.previewWidth}px`,
		height: `${layout.previewHeight}px`,
		pointerEvents: "none",
	});
	slots.forEach((slot, index) => {
		const cover = document.createElement(slot.src === null ? "div" : "img");
		cover.setAttribute("data-books-drag-cover", "");
		cover.setAttribute("data-cover-index", String(index));
		if (slot.src !== null) {
			(cover as HTMLImageElement).src = slot.src;
		}
		const front = index === 0;
		const left = layout.paddingX + layout.coverWidth * slot.offsetX;
		const top =
			layout.paddingTop + (front ? 0 : layout.coverWidth * FRONT_LIFT);
		const scaled = slot.scale === 1 ? "" : ` scale(${slot.scale})`;
		Object.assign(cover.style, {
			position: "absolute",
			left: `${left}px`,
			top: `${top}px`,
			width: `${layout.coverWidth}px`,
			height: `${layout.coverHeight}px`,
			boxSizing: "border-box",
			objectFit: "cover",
			display: "block",
			borderRadius: `${CORNER_RADIUS_PX}px`,
			border: "none",
			background:
				slot.src === null
					? "linear-gradient(90deg, #6f5f4d 0%, #6f5f4d 7%, #9e8a73 7%, #9e8a73 100%)"
					: "#8a8a8e",
			boxShadow: SHADOW,
			transform: `rotate(${slot.angle}deg)${scaled}`,
			transformOrigin: "50% 100%",
			zIndex: String(slot.zIndex),
		});
		preview.append(cover);
	});
	if (count > 1) {
		const badge = document.createElement("span");
		badge.textContent = String(count);
		const badgeRoom = BADGE_HEIGHT_PX / 2;
		Object.assign(badge.style, {
			position: "absolute",
			right: `${layout.paddingX - badgeRoom}px`,
			top: `${layout.paddingTop - badgeRoom}px`,
			zIndex: String(slots.length + 1),
			minWidth: `${BADGE_HEIGHT_PX}px`,
			height: `${BADGE_HEIGHT_PX}px`,
			padding: "0 6px",
			boxSizing: "border-box",
			borderRadius: `${BADGE_HEIGHT_PX / 2}px`,
			background: "#ff3b30",
			color: "white",
			font: "600 var(--ctd-text-caption, 12px) / 20px system-ui, sans-serif",
			textAlign: "center",
			boxShadow: "0 1px 3px rgb(0 0 0 / 0.3)",
		});
		preview.append(badge);
	}
	return preview;
};
