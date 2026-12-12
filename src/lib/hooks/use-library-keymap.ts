import type { RefObject } from "react";
import type { LibraryBook } from "@/bindings";
import type { BookGridHandle } from "@/components/molecules/BookGrid";
import { safeAsyncEventHandler } from "@/lib/async";
import { primaryLocalPath } from "@/lib/book-files";
import {
	clearSelection,
	extendSelection,
	selectAll,
	selectOnly,
} from "@/lib/book-selection";
import { useKeymap } from "@/lib/hooks/use-keymap";
import { selectingContent } from "@/lib/chrome-guards";
import { keyboardBusyAt } from "@/lib/keyboard-owner";
import type { KeyBinding, SelectionDirection } from "@/lib/keymap";
import { moveSelection } from "@/lib/keymap";
import { usePlatform } from "@/lib/platform/context";
import {
	followWithDetails,
	openBookDetails,
	updateBookSelection,
	useBookSelectionStore,
} from "@/stores/book-selection/store";

interface LibraryKeymapOptions {
	/**
	 * Indexed view of the filtered library: length is the total match count,
	 * `undefined` entries are books whose page has not been fetched yet.
	 * The cursor tracks the INDEX, so arrow keys can move onto an unfetched
	 * slot; the scroll-into-view below makes its page load, and the book
	 * joins the selection once it arrives (use-book-selection).
	 */
	books: (LibraryBook | undefined)[];
	drawerOpened: boolean;
	searchInputRef: RefObject<HTMLInputElement | null>;
	gridContainerRef: RefObject<HTMLElement | null>;
	/**
	 * The virtualized grid's columns, and its way to bring a row that is not
	 * mounted into view so the selected card mounts and renders its ring.
	 */
	gridRef: RefObject<BookGridHandle | null>;
	onClearSearch: () => void;
}

const ARROW_CHORDS: [string, SelectionDirection][] = [
	["arrowup", "up"],
	["arrowdown", "down"],
	["arrowleft", "left"],
	["arrowright", "right"],
	["home", "first"],
	["end", "last"],
	["pageup", "pageUp"],
	["pagedown", "pageDown"],
];

// An open menu, sheet or alert owns the keyboard; the grid behind it must
// not move its selection on the same keystroke.
const MENU_OR_ALERT = '[role="menu"], [role="alertdialog"]';
const OVERLAY_SELECTOR = `${MENU_OR_ALERT}, [role="dialog"]`;
const gridOwnsKeyboard = () =>
	!document.activeElement?.closest(OVERLAY_SELECTOR);
const gridOwnsActivation = () =>
	gridOwnsKeyboard() && !document.activeElement?.closest("button");

// The details drawer shows the selection, so arrows pressed in it still
// move through the grid, unless they belong to a control there (a list,
// a pop-up, a field).
const ARROW_WIDGETS =
	'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"], [role="combobox"], [role="tablist"], [role="radiogroup"], [role="slider"], [role="tree"], [role="grid"]';
const arrowsMoveGrid = (grid: RefObject<HTMLElement | null>) => () => {
	const focused = document.activeElement;
	if (focused === null || focused === grid.current || focused === document.body)
		return true;
	if (focused.closest(MENU_OR_ALERT)) return false;
	const inDrawer = focused.closest("[data-drawer]") !== null;
	if (!inDrawer) return gridOwnsKeyboard();
	return focused.closest(ARROW_WIDGETS) === null;
};

export const useLibraryKeymap = ({
	books,
	drawerOpened,
	searchInputRef,
	gridContainerRef,
	gridRef,
	onClearSearch,
}: LibraryKeymapOptions): void => {
	const { quickLook } = usePlatform().fileOpener;
	const selection = useBookSelectionStore((state) => state.selection);
	const cursor =
		selection.cursor >= 0 && selection.cursor < books.length
			? selection.cursor
			: -1;
	const cursorBook = cursor >= 0 ? books[cursor] : undefined;

	const revealIndex = (index: number) => {
		// The grid is virtualized: the target row may not be mounted, so ask
		// the virtualizer to scroll it into view first (which also pages the
		// books covering it in). When the card is already mounted, the
		// follow-up scrollIntoView fine-tunes alignment.
		gridRef.current?.scrollToIndex(index);
		const book = books[index];
		if (book !== undefined) {
			document
				.querySelector(`[data-book-id="${CSS.escape(book.id)}"]`)
				?.scrollIntoView({ block: "nearest" });
		}
	};

	const moveBy = (direction: SelectionDirection, extend: boolean) => {
		const nextIndex = moveSelection({
			index: cursor,
			count: books.length,
			columns: gridRef.current?.columns ?? 1,
			direction,
			rowsPerPage: gridRef.current?.rowsPerPage() ?? 1,
		});
		if (nextIndex < 0 || nextIndex >= books.length) return;
		updateBookSelection((current) =>
			extend
				? extendSelection(current, nextIndex, books)
				: selectOnly(nextIndex, books[nextIndex]?.id),
		);
		const book = books[nextIndex];
		if (book !== undefined && !extend) followWithDetails(book);
		revealIndex(nextIndex);
	};

	// Spotlight-style hand-off: commit the query and drop into the results.
	const leaveSearchForGrid = () => {
		gridContainerRef.current?.focus();
		if (books.length === 0) return;
		updateBookSelection(() => selectOnly(0, books[0]?.id));
		revealIndex(0);
	};

	const bindings: KeyBinding[] = [];

	// Escape in the search field clears it and hands the keyboard to the
	// grid, with the details open too (an empty field lets the details
	// panel take the press; see panelTakesEscape in keymap.ts).
	bindings.push({
		chord: "escape",
		allowInEditable: true,
		when: () => document.activeElement === searchInputRef.current,
		onMatch: () => {
			onClearSearch();
			gridContainerRef.current?.focus();
		},
	});

	if (!drawerOpened) {
		bindings.push(
			{
				chord: "enter",
				allowInEditable: true,
				when: () => document.activeElement === searchInputRef.current,
				onMatch: leaveSearchForGrid,
			},
			{
				chord: "arrowdown",
				allowInEditable: true,
				when: () => document.activeElement === searchInputRef.current,
				onMatch: leaveSearchForGrid,
			},
			{
				chord: "escape",
				when: gridOwnsKeyboard,
				onMatch: () => updateBookSelection(clearSelection),
			},
		);
		if (cursorBook !== undefined) {
			bindings.push({
				chord: "enter",
				when: gridOwnsActivation,
				onMatch: () => openBookDetails(cursorBook),
			});
		}
	}
	// As ⌘-click and ⇧-click do, ⌘A changes the selection and keeps the
	// details open. Focus in the details counts as the grid, as for
	// Edit > Select All, unless text is being selected there.
	bindings.push({
		chord: "mod+a",
		when: () => !keyboardBusyAt(document.activeElement) && !selectingContent(),
		onMatch: () => updateBookSelection(selectAll),
	});
	const arrowsAllowed = arrowsMoveGrid(gridContainerRef);
	for (const [chord, direction] of ARROW_CHORDS) {
		bindings.push(
			{
				chord,
				when: arrowsAllowed,
				onMatch: () => moveBy(direction, false),
			},
			{
				chord: `shift+${chord}`,
				when: arrowsAllowed,
				onMatch: () => moveBy(direction, true),
			},
		);
	}
	if (cursorBook !== undefined && quickLook.isSome) {
		bindings.push({
			chord: "space",
			when: gridOwnsActivation,
			onMatch: () => {
				const path = primaryLocalPath(cursorBook);
				if (path !== null) safeAsyncEventHandler(() => quickLook.value(path))();
			},
		});
	}

	useKeymap(bindings);
};
