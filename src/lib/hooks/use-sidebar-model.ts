import type { GoDestination } from "@/bindings";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { shortcutEnvironment } from "@/lib/app-shortcuts";
import type { ContextMenuEntry } from "@/lib/context-menu";
import {
	type BrowserSessionControls,
	useBrowserSessionControls,
} from "@/lib/hooks/use-browser-session";
import {
	type ContextMenuButton,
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
import { useShortcutHints } from "@/lib/hooks/use-shortcut-hints";
import { useUpdateNotice } from "@/lib/hooks/use-update-notice";
import { usesCommandKey } from "@/lib/keymap";
import { none, type Option, some } from "@/lib/option";
import { usePlatform } from "@/lib/platform/context";
import type { OperatingSystem } from "@/lib/platform/os";
import type { SmartShelf } from "@/lib/platform/settings/types";
import {
	routeFiltersFromSearch,
	shelfInLibrary,
	shelfLeftRoute,
	shelfMatchesRoute,
	shelfRouteFilters,
} from "@/lib/shelves";
import {
	activeSidebarPosition,
	SIDEBAR_ROUTE_IDS,
	SIDEBAR_ROUTES,
	shelfPosition,
} from "@/lib/sidebar-navigation";
import { LibraryState, useLibraryState } from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";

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

/** The controls that open the menu of the open library. */
export interface LibraryMenu {
	/** For a control that opens the menu with a right-click or a key. */
	target: ContextMenuTarget;
	/** For the "Library" heading, which opens the menu with a click. */
	button: ContextMenuButton;
}

export interface SidebarModel {
	view: SidebarViewModel;
	/** Two or more local libraries: the header switches between them. */
	libraryPicker: boolean;
	/** The open library's own menu (Show in Finder, Forget…). */
	libraryMenu: Option<LibraryMenu>;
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
	const allShelves = useSettings((s) => s.smartShelves);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	const shelves = useMemo(
		() => allShelves.filter((shelf) => shelfInLibrary(shelf.filter, libraryId)),
		[allShelves, libraryId],
	);
	const activeShelfId = useLibraryView((s) => s.activeShelfId);
	const routeFilters = routeFiltersFromSearch(search);
	const openShelfIndex =
		activeShelfId === null
			? null
			: shelves.findIndex(
					(shelf) =>
						shelf.id === activeShelfId &&
						shelfMatchesRoute(shelf.filter, routeFilters),
				);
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
		routeFilters,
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
	const env = shortcutEnvironment(platform);
	// Ctrl/⌘+digit is bound only in the desktop app (a browser keeps it).
	const shortcutHints = useShortcutHints(
		usesCommandKey(env.os) ? "Meta" : "Control",
		env.desktop && platform.window.isMain,
	);

	const libraryCount = useSettings((s) => s.libraryPaths.length);
	const hydrated = useSettings((s) => s.hydrated);
	const applyShelf = useLibraryView((s) => s.applyShelf);
	const resetToAllBooks = useLibraryView((s) => s.resetToAllBooks);
	const syncActiveShelf = useLibraryView((s) => s.syncActiveShelf);
	const detachShelf = useLibraryView((s) => s.detachShelf);
	const { author_id, series_id, tag_id, publisher_id } = routeFilters;

	// activeShelfId comes from localStorage, shelves from settings.json; drop a
	// shelf id that no longer exists once settings have hydrated, or apply the
	// filter of the shelf again.
	useEffect(() => {
		if (hydrated) {
			syncActiveShelf(smartShelves);
		}
	}, [hydrated, smartShelves, syncActiveShelf]);

	// A shelf is only "showing" while the route carries its tag/author/series/
	// publisher filter. When the route stops matching (the filter token was
	// removed, or the app relaunched on a bare route), release the shelf
	// rather than label a different view with its name.
	useEffect(() => {
		if (!hydrated || currentPathname !== "/") return;
		const { activeShelfId: currentId } = useLibraryView.getState();
		const active = smartShelves.find((shelf) => shelf.id === currentId);
		if (
			shelfLeftRoute(
				{ author_id, series_id, tag_id, publisher_id },
				active?.filter,
			)
		) {
			detachShelf();
		}
	}, [
		hydrated,
		currentPathname,
		smartShelves,
		author_id,
		series_id,
		tag_id,
		publisher_id,
		detachShelf,
	]);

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
			})),
			onOpenShelf: (shelf) => {
				applyShelf(shelf);
				void navigate({ to: "/", search: shelfRouteFilters(shelf.filter) });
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
			? some({
					target: contextMenu.target(
						libraryActions.items.value,
						"Library actions",
					),
					button: contextMenu.menuButton(
						libraryActions.items.value,
						"Library actions",
					),
				})
			: none(),
		contextMenu,
		shelfDelete,
		removeLibrary: libraryActions.remove,
	});
};
