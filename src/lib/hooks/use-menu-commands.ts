import { useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";
import {
	pageShortcuts,
	shelfShortcuts,
	shortcutEnvironment,
	sidebarStepShortcuts,
	type TShortcutCommand,
} from "@/lib/app-shortcuts";
import { placeLink } from "@/lib/book-page";
import { selectAll } from "@/lib/book-selection";
import {
	allowsNativeSelectAll,
	selectAllWithinContent,
	selectingContent,
} from "@/lib/chrome-guards";
import { useAddBook } from "@/lib/hooks/use-add-book";
import {
	type AddLibraryFlow,
	useAddLibraryFlow,
} from "@/lib/hooks/use-add-library-flow";
import { useBookSelectionActions } from "@/lib/hooks/use-book-selection";
import { useKeymap } from "@/lib/hooks/use-keymap";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { useOpenSettings } from "@/lib/hooks/use-open-settings";
import { useShowingBookFilters } from "@/lib/hooks/use-showing-page";
import { useSidebarNavigation } from "@/lib/hooks/use-sidebar-model";
import { listen } from "@/lib/hooks/use-window-chrome-state";
import { keyboardBusyAt, overlayOpen } from "@/lib/keyboard-owner";
import type { KeyBinding } from "@/lib/keymap";
import { appUndo, isBookCommand, selectAllOwner } from "@/lib/menu-commands";
import { usePlatform } from "@/lib/platform/context";
import {
	SIDEBAR_ROUTES,
	sidebarItems,
	stepSidebarPosition,
} from "@/lib/sidebar-navigation";
import { useBookEditor } from "@/stores/book-editor/store";
import { updateBookSelection } from "@/stores/book-selection/store";
import { useLibraryView } from "@/stores/library-view/store";
import {
	requestFind,
	requestSearchReset,
	setShelfSheetOpen,
} from "@/stores/menu-requests/store";
import { toggleSidebar } from "@/stores/sidebar/store";
import { redoLast, undoLast, useUndoStore } from "@/stores/undo/store";

const keyboardBusy = () => keyboardBusyAt(document.activeElement);

/**
 * Edit > Undo / Redo: a focused text field's own undo, else the open book
 * editor's, else the app's undo history.
 */
const runUndo = (command: "undo" | "redo") => {
	if (keyboardBusy()) {
		document.execCommand(command);
		return;
	}
	const { editor } = useBookEditor.getState();
	if (editor.isSome) {
		if (command === "undo" && editor.value.undo.isSome)
			editor.value.undo.value();
		return;
	}
	(command === "undo" ? undoLast() : redoLast()).catch((error: unknown) =>
		console.error(`Couldn't ${command}:`, error),
	);
};

const hasUndo = (command: "undo" | "redo") => {
	const undo = appUndo(
		useBookEditor.getState().editor,
		useUndoStore.getState().history,
	);
	return (command === "undo" ? undo.undoLabel : undo.redoLabel) !== null;
};

/**
 * Carries out the menu bar's commands and, where there is no menu bar, the
 * same shortcuts from the keyboard. Mounted once, in the library window's
 * shell; Add Library… opens the flow it returns.
 */
export const useMenuCommands = (): { addLibrary: AddLibraryFlow } => {
	const platform = usePlatform();
	const navigate = useNavigate();
	const router = useRouter();
	const { bookPage, shelves, activePosition } = useSidebarNavigation();
	const filters = useShowingBookFilters();
	// The books grid, with its search field, is on screen. An unavailable
	// shelf page renders EmptyState with no search field or books.
	const bookPageShowing =
		bookPage.kind === "page" &&
		(bookPage.place.kind !== "shelf" || filters.onShelf);
	const selectionActions = useBookSelectionActions();
	const { activeLibrary, switchTo } = useLibrarySelection();
	const addLibrary = useAddLibraryFlow();
	const { startAddBook } = useAddBook();
	const openSettings = useOpenSettings();
	const env = shortcutEnvironment(platform);
	const enabled = platform.window.isMain;

	/** The sidebar's nth shelf, in its order. */
	const shelfAt = (index: number) => shelves[index];

	/** Next or previous sidebar item (route items, then shelves), wrapping. */
	const stepSidebar = (step: 1 | -1) => {
		const items = sidebarItems(shelves.length);
		const target =
			items[stepSidebarPosition(activePosition, items.length, step)];
		if (target === undefined) return;
		if (target.kind === "route") run({ go: target.id });
		else openShelf(target.index);
	};

	/** Opens the sidebar's nth shelf, as a click on it does. */
	const openShelf = (index: number) => {
		const shelf = shelfAt(index);
		if (shelf === undefined) return;
		void navigate(placeLink({ kind: "shelf", id: shelf.id }));
	};

	/** The book page that is showing will do; from any other page, All Books. */
	const toBooks = () => {
		if (!bookPageShowing) void navigate({ to: SIDEBAR_ROUTES.allBooks.path });
	};

	const run = (command: TShortcutCommand) => {
		if (isBookCommand(command)) {
			if (selectionActions.selectedCount > 0) selectionActions.run(command);
			return;
		}
		if (typeof command !== "string") {
			if ("sort" in command) filters.setSortOrder(command.sort);
			else if ("go" in command) {
				// All Books also clears the search and unread-only, like the
				// sidebar link.
				if (command.go === "allBooks") {
					useLibraryView.getState().resetToAllBooks();
					requestSearchReset();
					void navigate({ to: SIDEBAR_ROUTES.allBooks.path, search: {} });
				} else void navigate({ to: SIDEBAR_ROUTES[command.go].path });
			} else void switchTo(command.switchLibrary);
			return;
		}
		switch (command) {
			case "find":
				toBooks();
				requestFind();
				return;
			case "new-shelf":
				toBooks();
				setShelfSheetOpen(true);
				return;
			case "toggle-sidebar":
				toggleSidebar();
				return;
			case "view-as-grid":
				toBooks();
				useLibraryView.getState().setView("grid");
				return;
			case "view-as-list":
				toBooks();
				useLibraryView.getState().setView("list");
				return;
			case "toggle-unread-only":
				filters.setHideRead(!filters.hideRead);
				return;
			case "go-back":
				router.history.back();
				return;
			case "go-forward":
				router.history.forward();
				return;
			case "add-library":
				addLibrary.start();
				return;
			case "show-library-in-file-manager":
				if (activeLibrary && platform.capabilities.canRevealInFileManager)
					platform.fileOpener
						.revealInFileManager(activeLibrary.absolutePath)
						.catch((error: unknown) => console.error("Show library:", error));
				return;
			case "undo":
			case "redo":
				runUndo(command);
				return;
			case "select-all":
				if (selectingContent()) selectAllWithinContent();
				else if (selectAllOwner(keyboardBusy(), bookPageShowing) === "books")
					updateBookSelection(selectAll);
				else if (allowsNativeSelectAll(document.activeElement))
					document.execCommand("selectAll");
				return;
			case "add-book":
				startAddBook();
				return;
			case "open-settings":
				openSettings();
		}
	};

	const onMenuCommand = useEffectEvent(run);
	useEffect(() => {
		if (!enabled || !platform.menu.isSome) return;
		return listen(platform.menu.value.onCommand(onMenuCommand), "Menu bar");
	}, [enabled, platform]);

	const guard = (
		command: TShortcutCommand,
	): Pick<KeyBinding, "when" | "allowInEditable"> => {
		if (isBookCommand(command))
			return {
				when: () => selectionActions.selectedCount > 0 && !keyboardBusy(),
			};
		// Go keys (Ctrl+1…5) stay out of fields, where the digit row types.
		if (typeof command !== "string" && "go" in command)
			return { when: () => !overlayOpen() };
		switch (command) {
			case "find":
				// A browser keeps its own Find on pages without a search field.
				return {
					allowInEditable: true,
					when: () => !overlayOpen() && (env.desktop || bookPageShowing),
				};
			case "go-back":
			case "go-forward":
				return { when: () => !overlayOpen() };
			case "undo":
			case "redo":
				// Nothing to undo: the key stays the browser's and the field's.
				return { when: () => !keyboardBusy() && hasUndo(command) };
			default:
				return { allowInEditable: true, when: () => !overlayOpen() };
		}
	};
	useKeymap(
		enabled
			? [
					...pageShortcuts(env).map(({ command, chord }) => ({
						chord,
						onMatch: () => run(command),
						...guard(command),
					})),
					...shelfShortcuts(env).map(({ index, chord }) => ({
						chord,
						onMatch: () => openShelf(index),
						when: () => !overlayOpen() && shelfAt(index) !== undefined,
					})),
					...sidebarStepShortcuts(env).map(({ step, chord }) => ({
						chord,
						onMatch: () => stepSidebar(step),
						when: () => !overlayOpen(),
					})),
				]
			: [],
	);

	return { addLibrary };
};
