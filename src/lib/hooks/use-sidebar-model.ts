import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import type { GoDestination } from "@/bindings";
import { shortcutEnvironment } from "@/lib/app-shortcuts";
import type { ContextMenuEntry } from "@/lib/context-menu";
import {
	type BrowserSessionControls,
	useBrowserSessionControls,
} from "@/lib/hooks/use-browser-session";
import {
	type ContextMenuController,
	type ContextMenuTarget,
	useContextMenu,
} from "@/lib/hooks/use-context-menu";
import { useLibraryActionsMenu } from "@/lib/hooks/use-library-actions-menu";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { useOpenSettings } from "@/lib/hooks/use-open-settings";
import type { RemoveLibrary } from "@/lib/hooks/use-remove-library";
import {
	type ShelfDelete,
	type ShelfRenameActions,
	useShelfDelete,
	useShelfRename,
} from "@/lib/hooks/use-shelf-actions";
import {
	type ShelfDropTarget,
	useShelfDropTargets,
} from "@/lib/hooks/use-shelf-drop";
import { useShortcutHints } from "@/lib/hooks/use-shortcut-hints";
import { useUpdateNotice } from "@/lib/hooks/use-update-notice";
import { usesCommandKey } from "@/lib/keymap";
import { none, type Option, some } from "@/lib/option";
import { usePlatform } from "@/lib/platform/context";
import { setShelfSheetOpen } from "@/stores/menu-requests/store";
import type { OperatingSystem } from "@/lib/platform/os";
import type { SmartShelf } from "@/lib/platform/settings/types";
import { isBooksPath, routeAtLocation } from "@/lib/navigation/place-routes";
import { shelfIdAtPath, shelfNavigation } from "@/lib/navigation/shelf-routes";
import { libraryShelves } from "@/lib/shelves";
import {
	activeSidebarPosition,
	SIDEBAR_ROUTE_IDS,
	SIDEBAR_ROUTES,
	shelfPosition,
} from "@/lib/sidebar-navigation";
import { LibraryState, useLibraryState } from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";
import { useShelves } from "@/stores/shelves/store";

export interface SidebarRouteRow {
	id: GoDestination;
	path: string;
	label: string;
	active: boolean;
	/** Clicking All Books also clears the search and the shelf. */
	onSelect?: () => void;
}

export interface SidebarShelf {
	shelf: SmartShelf;
	active: boolean;
	/** Its right-click menu, plus F2 to rename, as on Windows and in Finder. */
	keys: ContextMenuTarget;
	/** Books dragged from the grid go on the shelf. */
	drop: ShelfDropTarget;
}

export interface SidebarUpdateNotice {
	/** "Citadel 1.4 is ready". */
	title: string;
	onRestart: () => void;
	menu: ContextMenuTarget;
}

export interface SidebarViewModel {
	routes: SidebarRouteRow[];
	shelves: SidebarShelf[];
	onOpenShelf: (shelf: SmartShelf) => void;
	/** Saves the books page's current view as a new shelf. */
	onNewShelf: () => void;
	rename: ShelfRenameActions;
	updateNotice: Option<SidebarUpdateNotice>;
	showSettingsButton: boolean;
	settingsShowing: boolean;
	onOpenSettings: () => void;
	/** The signed-in browser user; null on desktop. */
	session: BrowserSessionControls | null;
	/** Ctrl (⌘) is held: each item shows the digit of its shortcut. */
	shortcutHints: boolean;
	/** Writes those shortcuts as this OS does (⌘1, Ctrl+1). */
	shortcutOs: OperatingSystem;
}

export interface SidebarModel {
	view: SidebarViewModel;
	/** Two or more local libraries: the header switches between them. */
	libraryPicker: boolean;
	/** The open library's own menu (Show in Finder, Forget…). */
	libraryMenu: Option<ContextMenuTarget>;
	contextMenu: ContextMenuController;
	shelfDelete: ShelfDelete;
	removeLibrary: RemoveLibrary;
}

/**
 * The sidebar's items and which one is showing, from the route and the open
 * shelf: what the sidebar draws and the keys that walk it both read.
 */
export const useSidebarNavigation = () => {
	const { pathname, search } = useRouterState({
		select: (state) => state.location,
	});
	const allShelves = useShelves((s) => s.shelves);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	const shelves = useMemo(
		() => libraryShelves(allShelves, libraryId),
		[allShelves, libraryId],
	);
	const pathShelfId = shelfIdAtPath(pathname);
	const shelfId = pathShelfId.isSome ? pathShelfId.value : null;
	const openShelfIndex =
		shelfId === null
			? null
			: shelves.findIndex((shelf) => shelf.id === shelfId);
	const shown = routeAtLocation(pathname, search);
	const routeFilters = shown.isSome ? shown.value : {};
	const setActiveShelfId = useLibraryView((s) => s.setActiveShelfId);
	useEffect(() => {
		setActiveShelfId(shelfId);
	}, [shelfId, setActiveShelfId]);
	return {
		pathname,
		routeFilters,
		shelves,
		/** The item showing, by display position, or -1; ⌃Tab steps from it. */
		activePosition: activeSidebarPosition({ pathname, openShelfIndex }),
	};
};

/** Everything the library window's sidebar shows; none until a library is open. */
export const useSidebarModel = (): Option<SidebarModel> => {
	const state = useLibraryState();
	const {
		pathname: currentPathname,
		shelves: smartShelves,
		activePosition,
	} = useSidebarNavigation();
	const navigate = useNavigate();
	const platform = usePlatform();
	const onOpenSettings = useOpenSettings();
	const session = useBrowserSessionControls();
	const notice = useUpdateNotice();
	const contextMenu = useContextMenu();
	const rename = useShelfRename();
	const shelfDelete = useShelfDelete();
	const libraryActions = useLibraryActionsMenu();
	const shelfDrop = useShelfDropTargets(
		useLibrarySelection().activeLibrary?.id,
	);
	const env = shortcutEnvironment(platform);
	// Ctrl/⌘+digit is bound only in the desktop app (a browser keeps it).
	const shortcutHints = useShortcutHints(
		usesCommandKey(env.os) ? "Meta" : "Control",
		env.desktop && platform.window.isMain,
	);

	const libraryCount = useSettings((s) => s.libraryPaths.length);
	const shelvesLoaded = useShelves((s) => s.loaded);
	const resetToAllBooks = useLibraryView((s) => s.resetToAllBooks);
	const setActiveShelfId = useLibraryView((s) => s.setActiveShelfId);
	const clearMissingActiveShelf = useLibraryView(
		(s) => s.clearMissingActiveShelf,
	);

	// activeShelfId is in memory; drop a shelf id that no longer exists once
	// the active library's shelves have loaded.
	useEffect(() => {
		if (shelvesLoaded) {
			clearMissingActiveShelf(smartShelves.map((shelf) => shelf.id));
		}
	}, [shelvesLoaded, smartShelves, clearMissingActiveShelf]);

	if (state !== LibraryState.ready) return none();

	const shelfKeys = (shelf: SmartShelf): ContextMenuTarget => {
		const items: ContextMenuEntry[] = [
			{
				id: "rename",
				label: "Rename",
				onSelect: () => rename.startRename(shelf),
			},
			{ type: "separator", id: "rename-separator" },
			{
				id: "delete",
				label: "Delete…",
				destructive: true,
				onSelect: () => shelfDelete.requestDelete(shelf),
			},
		];
		const menu = contextMenu.target(items, `Shelf ${shelf.name}`);
		return {
			onContextMenu: menu.onContextMenu,
			onKeyDown: (event) => {
				if (event.key !== "F2") return menu.onKeyDown(event);
				event.preventDefault();
				rename.startRename(shelf);
			},
		};
	};

	return some({
		view: {
			routes: SIDEBAR_ROUTE_IDS.map((id, position) => ({
				id,
				...SIDEBAR_ROUTES[id],
				active: activePosition === position,
				...(id === "allBooks" && { onSelect: resetToAllBooks }),
			})),
			shelves: smartShelves.map((shelf, index) => ({
				shelf,
				active: activePosition === shelfPosition(index),
				keys: shelfKeys(shelf),
				drop: shelfDrop(shelf.id),
			})),
			onOpenShelf: (shelf) => {
				setActiveShelfId(shelf.id);
				void navigate(shelfNavigation(shelf.id));
			},
			onNewShelf: () => {
				if (!isBooksPath(currentPathname)) {
					void navigate({ to: SIDEBAR_ROUTES.allBooks.path });
				}
				setShelfSheetOpen(true);
			},
			rename,
			shortcutHints,
			shortcutOs: env.os,
			updateNotice: notice.isSome
				? some({
						title: notice.value.title,
						onRestart: notice.value.restart,
						menu: contextMenu.target(
							[
								{
									id: "hide",
									label: "Hide Until Next Update",
									onSelect: notice.value.hide,
								},
							],
							"Update actions",
						),
					})
				: none(),
			showSettingsButton: !(
				platform.capabilities.supportsNativeWindows && platform.os === "macos"
			),
			settingsShowing: currentPathname === "/settings",
			onOpenSettings,
			session,
		},
		libraryPicker: platform.capabilities.canPickLocalFiles && libraryCount >= 2,
		libraryMenu: libraryActions.items.isSome
			? some(contextMenu.target(libraryActions.items.value, "Library actions"))
			: none(),
		contextMenu,
		shelfDelete,
		removeLibrary: libraryActions.remove,
	});
};
