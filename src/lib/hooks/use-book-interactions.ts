import type {
	DragEvent,
	HTMLAttributes,
	PointerEvent,
	SyntheticEvent,
} from "react";
import { useMemo, useRef } from "react";
import type { LibraryBook } from "@/bindings";
import type { BookClickModifiers } from "@/lib/book-selection";
import { movedBeyondClickSlop } from "@/lib/book-selection";
import type { ContextMenuOpenEvent } from "./use-context-menu";

export interface BookActions {
	onPress: (
		index: number,
		book: LibraryBook,
		modifiers: BookClickModifiers,
	) => void;
	onContextMenu: (
		event: ContextMenuOpenEvent,
		index: number,
		book: LibraryBook,
	) => void;
	/**
	 * A touch held for `LONG_PRESS_MS`: toggles its book while a selection
	 * is active, otherwise opens the menu; without it, the hold opens it.
	 */
	onLongPress?: (
		event: ContextMenuOpenEvent,
		index: number,
		book: LibraryBook,
	) => void;
	onDragStart: (event: DragEvent, index: number, book: LibraryBook) => void;
	/**
	 * A mouse pressed a book: a drag may follow, so what it needs can be
	 * made now rather than as it starts.
	 */
	onPressStart?: (
		event: PointerEvent<HTMLElement>,
		index: number,
		book: LibraryBook,
	) => void;
}

interface PressOrigin {
	bookId: string;
	x: number;
	y: number;
	/** A touch held this long opens the book's menu (`LONG_PRESS_MS`). */
	holdTimer?: ReturnType<typeof setTimeout>;
	/** The hold opened the menu: the click that ends the press is not a tap. */
	heldOpen?: boolean;
	/** Marked `data-holding` while the hold runs, so it can show the press. */
	held?: HTMLElement;
}
interface PressState {
	current: PressOrigin | null;
}

/**
 * How long a touch stays down before it opens the menu, as on iOS. The held
 * element is marked `data-holding` meanwhile, for CSS to show the hold
 * building (as `--long-press-ms`), without re-rendering a row.
 */
export const LONG_PRESS_MS = 500;

const endHold = (press: PressOrigin | null) => {
	if (!press) return;
	clearTimeout(press.holdTimer);
	press.holdTimer = undefined;
	press.held?.removeAttribute("data-holding");
	press.held = undefined;
};

/** A link or button inside the book (a row's series link) is its own press. */
const onInnerControl = (event: SyntheticEvent<HTMLElement>): boolean => {
	const control =
		(event.target as Partial<Element> | null)?.closest?.("a[href], button") ??
		null;
	return (
		control !== null &&
		control !== event.currentTarget &&
		event.currentTarget.contains(control)
	);
};

/** Bind selection, menus and dragging without owning the book's markup or layout. */
export const bookInteractionBindings = (
	actions: BookActions,
	pressedAt: PressState,
) => {
	const cache = new WeakMap<
		LibraryBook,
		{ index: number; props: HTMLAttributes<HTMLDivElement> }
	>();
	return (book: LibraryBook, index: number): HTMLAttributes<HTMLDivElement> => {
		const cached = cache.get(book);
		if (cached?.index === index) return cached.props;
		const props: HTMLAttributes<HTMLDivElement> = {
			draggable: true,
			onPointerDown: (event) => {
				endHold(pressedAt.current);
				if (onInnerControl(event)) {
					pressedAt.current = null;
					return;
				}
				const press: PressOrigin = {
					bookId: book.id,
					x: event.clientX,
					y: event.clientY,
				};
				// Touch has no right-click: holding a book opens its menu.
				if (event.pointerType === "touch") {
					press.held = event.currentTarget;
					press.held.setAttribute("data-holding", "");
					press.holdTimer = setTimeout(() => {
						endHold(press);
						press.heldOpen = true;
						const menuEvent = {
							clientX: press.x,
							clientY: press.y,
							preventDefault: () => {},
						};
						if (actions.onLongPress)
							actions.onLongPress(menuEvent, index, book);
						else actions.onContextMenu(menuEvent, index, book);
					}, LONG_PRESS_MS);
				}
				pressedAt.current = press;
				if (event.pointerType === "mouse" && event.button === 0)
					actions.onPressStart?.(event, index, book);
			},
			onPointerMove: (event) => {
				const press = pressedAt.current;
				if (
					press?.holdTimer !== undefined &&
					movedBeyondClickSlop(press, { x: event.clientX, y: event.clientY })
				)
					endHold(press);
			},
			onPointerUp: () => endHold(pressedAt.current),
			onPointerCancel: () => endHold(pressedAt.current),
			onClick: (event) => {
				const from = pressedAt.current;
				pressedAt.current = null;
				if (onInnerControl(event)) return;
				if (from?.heldOpen) return;
				if (
					from?.bookId === book.id &&
					movedBeyondClickSlop(from, { x: event.clientX, y: event.clientY })
				)
					return;
				actions.onPress(index, book, event);
			},
			onContextMenu: (event) => {
				// A browser that opens a menu on a long press (Android) is the
				// same press as the hold: one menu, whichever comes first.
				const press = pressedAt.current;
				if (press?.heldOpen) {
					event.preventDefault();
					return;
				}
				endHold(press);
				if (press) press.heldOpen = true;
				actions.onContextMenu(event, index, book);
			},
			onDragStart: (event) => {
				endHold(pressedAt.current);
				actions.onDragStart(event, index, book);
			},
		};
		cache.set(book, { index, props });
		return props;
	};
};

export const useBookInteractions = (actions: BookActions) => {
	const pressedAt = useRef<PressOrigin | null>(null);
	return useMemo(() => bookInteractionBindings(actions, pressedAt), [actions]);
};
