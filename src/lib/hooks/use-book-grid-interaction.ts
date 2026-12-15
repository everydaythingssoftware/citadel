import type React from "react";
import { useMemo, useRef } from "react";
import type { LibraryBook } from "@/bindings";
import { bookShortcutHint, shortcutEnvironment } from "@/lib/app-shortcuts";
import {
	downloadUrlDragData,
	dragCoverPaths,
	dragIconPath,
	primaryLocalPath,
	primaryRemoteFile,
} from "@/lib/book-files";
import { BOOK_COMMAND } from "@/lib/book-menu";
import { type ContextMenuEntry, isMenuItem } from "@/lib/context-menu";
import {
	bookClickIntent,
	clearSelection,
	extendSelection,
	selectedBookCount,
	selectedBooks,
	selectForContextMenu,
	selectOnly,
	toggleBook,
} from "@/lib/book-selection";
import { bookOptionLabel } from "@/lib/book-text";
import { dragOutGuard } from "@/lib/drag-out-guard";
import {
	BOOKS_DRAG_TYPE,
	dragPreview,
	dragPreviewGrip,
} from "@/lib/shelf-drop";
import { dragImageWidth } from "@/lib/platform/window/native-drag";
import { setBooksDragging, startBooksDrag } from "@/stores/shelf-drop/store";
import {
	currentShownBooks,
	useBookSelectionActions,
} from "@/lib/hooks/use-book-selection";
import {
	type ContextMenuController,
	type ContextMenuOpenEvent,
	isMenuKey,
	menuEventBelow,
	useContextMenu,
} from "@/lib/hooks/use-context-menu";
import { none, type Option, some } from "@/lib/option";
import { usePlatform } from "@/lib/platform/context";
import type { DragImage } from "@/lib/platform/types";
import {
	closeBookDetails,
	openBookDetails,
	updateBookSelection,
	useBookSelectionStore,
} from "@/stores/book-selection/store";
import { useLibraryStore } from "@/stores/library/store";
import type { BookActions } from "./use-book-interactions";

// Only Chromium reads `DownloadURL`; it is also the only engine with
// `navigator.userAgentData`. Elsewhere a cover drags nothing at all rather
// than its image as web content.
const supportsDownloadUrlDrag = () =>
	typeof navigator !== "undefined" && "userAgentData" in navigator;

/** A book's cover width in the grid, or its element's without one. */
const coverWidthOf = (element: Element): number =>
	(element.querySelector("img") ?? element).getBoundingClientRect().width;

/**
 * The native drag's image for books dragged from `element`: covers fanned
 * with the pressed book in front, at half its size in the grid.
 */
const nativeDragImage = (
	element: Element,
	front: LibraryBook,
	dragged: readonly LibraryBook[],
): DragImage => {
	const { coverThumbs } = useLibraryStore.getState();
	return {
		covers: dragCoverPaths(front, dragged, (candidate) =>
			dragIconPath(candidate, coverThumbs.get(candidate.id)),
		),
		count: dragged.filter((candidate) => primaryLocalPath(candidate) !== null)
			.length,
		width: dragImageWidth(coverWidthOf(element)),
	};
};

/** The DOM id `aria-activedescendant` points the grid at. */
export const bookDomId = (bookId: LibraryBook["id"]) => `book-${bookId}`;

/**
 * The browser drag's fanned covers, front first: each dragged book's
 * cover image as rendered, else its thumbnail or cover URL; a book
 * without a cover keeps a placeholder slot like the native drag.
 */
const browserDragCovers = (
	frontElement: Element,
	front: LibraryBook,
	dragged: readonly LibraryBook[],
): string[] => {
	const { coverThumbs } = useLibraryStore.getState();
	const coverOf = (candidate: LibraryBook): string | null => {
		const element =
			candidate.id === front.id
				? frontElement
				: document.getElementById(bookDomId(candidate.id));
		const img =
			element === null
				? null
				: element.matches("img")
					? element
					: element.querySelector("img");
		const rawSrc = img?.getAttribute("src") ?? "";
		const domSrc = rawSrc.length > 0 ? (img?.src ?? rawSrc) : null;
		return (
			domSrc ??
			coverThumbs.get(candidate.id)?.url ??
			candidate.cover_image?.url ??
			null
		);
	};
	return dragCoverPaths(front, dragged, coverOf);
};

/** A book as an option of the grid's listbox, in either view. */
export const bookOptionProps = (
	book: LibraryBook,
	index: number,
	setSize: number,
	selected: boolean,
) =>
	({
		"data-book-id": book.id,
		id: bookDomId(book.id),
		role: "option",
		"aria-selected": selected,
		"aria-posinset": index + 1,
		"aria-setsize": setSize,
		"aria-label": bookOptionLabel(book),
	}) as const;

/**
 * Where a book's menu opens without a pointer: below its list row's "…"
 * button, or below its cover in the grid. Nothing while it isn't mounted.
 */
export const bookMenuEventBelow = (
	bookId: LibraryBook["id"],
	preventDefault: () => void,
): Option<ContextMenuOpenEvent> => {
	const option = document.getElementById(bookDomId(bookId));
	if (option === null) return none();
	const anchor = option.querySelector("[data-menu-anchor]") ?? option;
	return some(menuEventBelow(anchor.getBoundingClientRect(), preventDefault));
};

export interface BookGridInteraction {
	bookActions: BookActions;
	menu: ContextMenuController;
	menuBookId: LibraryBook["id"] | undefined;
	/** The cursor's index in the results; -1 without one. */
	cursor: number;
	/** The option `aria-activedescendant` names: the cursor's book. */
	activeDescendant: string | undefined;
	/** A click on the grid's empty space clears the selection and details. */
	onBackgroundClick: (event: React.MouseEvent) => void;
	/** The Menu key or Shift-F10 on the grid: the menu for the cursor's book. */
	onGridKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}

/**
 * How the cover grid answers the pointer: a click shows the book's details,
 * ⌘-click and ⇧-click build a selection, a double-click opens the file, and
 * right-click and drag act on the selection. With a touch selection active,
 * a tap or a long press toggles the book instead. A click on empty grid space
 * clears the selection and closes the details.
 */
export const useBookGridInteraction = (
	books: readonly (LibraryBook | undefined)[],
	/** Read as the menu opens: what the page adds, as Add to Shelf. */
	pageEntries: () => ContextMenuEntry[] = () => [],
	/** A touch selection is active: taps and long presses toggle books. */
	selecting = false,
): BookGridInteraction => {
	const platform = usePlatform();
	const menu = useContextMenu();
	const menuBookId = useRef<LibraryBook["id"]>(undefined);
	const { run, menuEntries } = useBookSelectionActions();
	const cursor = useBookSelectionStore((state) => state.selection.cursor);
	const cursorBook = cursor >= 0 ? books[cursor] : undefined;

	const bookActions = useMemo<BookActions>(() => {
		const openMenu = (
			event: ContextMenuOpenEvent,
			index: number,
			book: LibraryBook,
		) => {
			menuBookId.current = book.id;
			updateBookSelection((selection) =>
				selectForContextMenu(selection, index, book.id),
			);
			const single =
				selectedBookCount(
					useBookSelectionStore.getState().selection,
					currentShownBooks().length,
				) === 1;
			const env = shortcutEnvironment(platform);
			const items = menuEntries().map((entry) => {
				if (!isMenuItem(entry)) return entry;
				const hint = bookShortcutHint(entry.id, env);
				return hint.isSome
					? {
							...entry,
							shortcut: hint.value.label,
							keyShortcuts: hint.value.aria,
						}
					: entry;
			});
			// The page's own group goes before Delete…, which stays last.
			const added = pageEntries();
			const last = items.at(-1);
			const deleteLast =
				last !== undefined &&
				isMenuItem(last) &&
				last.id === BOOK_COMMAND.delete;
			const head = deleteLast ? items.slice(0, -1) : items;
			menu.openAt(
				event,
				added.length === 0
					? items
					: [
							...head,
							{ type: "separator", id: "page-separator" },
							...added,
							...(deleteLast
								? [{ type: "separator" as const, id: "delete-separator" }, last]
								: []),
						],
				single ? book.title : "Book actions",
			);
		};
		return {
			onPress: (index, book, modifiers) => {
				const intent = bookClickIntent(modifiers, {
					os: platform.os,
					selecting,
				});
				switch (intent) {
					case "toggle":
						updateBookSelection((selection) =>
							toggleBook(selection, index, book.id),
						);
						return;
					case "extend":
						updateBookSelection((selection) =>
							extendSelection(selection, index, currentShownBooks()),
						);
						return;
					case "show":
						updateBookSelection(() => selectOnly(index, book.id));
						openBookDetails(book);
						return;
					case "open":
						run(
							platform.capabilities.canOpenLocalPaths
								? BOOK_COMMAND.open
								: BOOK_COMMAND.download,
						);
						return;
					case "none":
						return;
				}
			},

			onContextMenu: openMenu,

			onLongPress: (event, index, book) => {
				if (selecting)
					updateBookSelection((selection) =>
						toggleBook(selection, index, book.id),
					);
				else openMenu(event, index, book);
			},

			onPressStart: (event, index, book) => {
				if (!platform.window.startDrag.isSome) return;
				// The drag image is made as the book is pressed: by the time
				// the pointer has moved far enough to drag, it is ready.
				const dragged = selectedBooks(
					selectForContextMenu(
						useBookSelectionStore.getState().selection,
						index,
						book.id,
					),
					currentShownBooks(),
				);
				platform.window.prepareDragImage(
					nativeDragImage(event.currentTarget, book, dragged),
				);
			},

			onDragStart: (event, index, book) => {
				updateBookSelection((selection) =>
					selectForContextMenu(selection, index, book.id),
				);
				const dragged = selectedBooks(
					useBookSelectionStore.getState().selection,
					currentShownBooks(),
				);
				const draggedIds = dragged.map((candidate) => candidate.id);
				const { startDrag } = platform.window;
				if (startDrag.isSome) {
					event.preventDefault();
					const paths = dragged.flatMap((candidate) => {
						const path = primaryLocalPath(candidate);
						return path !== null ? [path] : [];
					});
					if (paths.length === 0) return;
					const image = nativeDragImage(event.currentTarget, book, dragged);
					startBooksDrag(draggedIds);
					void startDrag
						.value(paths, { ...image, count: paths.length })
						.catch((error: unknown) => console.error(error))
						.finally(() => setBooksDragging(false));
					return;
				}
				const imageWidth = dragImageWidth(coverWidthOf(event.currentTarget));
				// Books dragged onto a sidebar shelf go on it; dragged out of the
				// window, the browser downloads the first one where it can.
				event.dataTransfer.effectAllowed = "copy";
				event.dataTransfer.setData(
					BOOKS_DRAG_TYPE,
					dragged.map((candidate) => candidate.id).join(","),
				);
				const preview = dragPreview(
					browserDragCovers(event.currentTarget, book, dragged),
					dragged.length,
					imageWidth,
				);
				document.body.append(preview);
				const grip = dragPreviewGrip(imageWidth);
				event.dataTransfer.setDragImage(preview, grip.x, grip.y);
				requestAnimationFrame(() => preview.remove());
				startBooksDrag(draggedIds);
				// The cover may scroll out of the window's grid mid-drag; the
				// window hears the end either way.
				const ended = () => {
					setBooksDragging(false);
					window.removeEventListener("dragend", ended);
					window.removeEventListener("drop", ended);
				};
				window.addEventListener("dragend", ended);
				window.addEventListener("drop", ended);
				const remote = primaryRemoteFile(book);
				if (remote === null || !supportsDownloadUrlDrag()) return;
				dragOutGuard.begin();
				event.currentTarget.addEventListener(
					"dragend",
					() => dragOutGuard.end(),
					{ once: true },
				);
				event.dataTransfer.setData("DownloadURL", downloadUrlDragData(remote));
				event.dataTransfer.setData("text/uri-list", remote.url);
			},
		};
	}, [platform, menu.openAt, run, menuEntries, pageEntries, selecting]);

	const onGridKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
		if (cursorBook === undefined || !isMenuKey(event)) return;
		const opened = bookMenuEventBelow(cursorBook.id, () =>
			event.preventDefault(),
		);
		if (opened.isSome)
			bookActions.onContextMenu(opened.value, cursor, cursorBook);
	};

	const onBackgroundClick = (event: React.MouseEvent) => {
		if (!(event.target instanceof Element)) return;
		if (event.target.closest("[data-book-id], button, a, input, label")) return;
		updateBookSelection(clearSelection);
		closeBookDetails();
	};

	return {
		bookActions,
		menu,
		menuBookId: menu.menu ? menuBookId.current : undefined,
		cursor,
		activeDescendant:
			cursorBook !== undefined ? bookDomId(cursorBook.id) : undefined,
		onBackgroundClick,
		onGridKeyDown,
	};
};
