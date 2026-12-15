import type { Meta, StoryObj } from "@storybook/react";
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { createContext, useContext, useMemo } from "react";
import { ContextMenu, type ContextMenuState } from "@/components/ui";
import type {
	SidebarRouteRow,
	SidebarShelf,
} from "@/lib/hooks/use-sidebar-model";
import { none, some } from "@/lib/option";
import { PlatformProvider } from "@/lib/platform/context";
import { createWebPlatform } from "@/lib/platform/create";
import { SIDEBAR_ROUTE_IDS, SIDEBAR_ROUTES } from "@/lib/sidebar-navigation";
import type { SmartShelf } from "@/lib/platform/settings/types";
import { updateNoticeTitle } from "@/lib/updates/update-notice";
import { SidebarView, type SidebarViewProps } from "./Sidebar";
import styles from "./Sidebar.module.css";

const shelf = (id: string, name: string): SmartShelf => ({
	id,
	name,
	filter: { query: "", sortOrder: "authorAz", hideRead: true },
});

const noop = () => {};
const keys = { onContextMenu: noop, onKeyDown: noop };
const drop = {
	over: false,
	acknowledged: false,
	acknowledgedDelta: null,
	onDragOver: noop,
	onDragLeave: noop,
	onDrop: noop,
};

const SHELVES: SidebarShelf[] = [
	{ shelf: shelf("unread", "Unread"), active: false, keys, drop },
	{ shelf: shelf("reading", "Reading Now"), active: true, keys, drop },
	{
		shelf: shelf("long", "Science Fiction Written Before the Moon Landing"),
		active: false,
		keys,
		drop,
	},
];

/** The route rows, with the one at `activePath` highlighted; null for none. */
const routeRows = (activePath: string | null): SidebarRouteRow[] =>
	SIDEBAR_ROUTE_IDS.map((id) => ({
		id,
		...SIDEBAR_ROUTES[id],
		active: SIDEBAR_ROUTES[id].path === activePath,
	}));

const BASE: SidebarViewProps = {
	libraryHeader: <h2 className={styles.sectionLabel}>Library</h2>,
	routes: routeRows("/authors"),
	shelves: [],
	onOpenShelf: noop,
	onNewShelf: noop,
	rename: {
		editing: none(),
		startRename: noop,
		editRename: noop,
		commitRename: async () => {},
		cancelRename: noop,
	},
	updateNotice: none(),
	showSettingsButton: false,
	settingsShowing: false,
	onOpenSettings: noop,
	session: null,
	shortcutHints: false,
	shortcutOs: "macos",
};

interface FrameProps extends SidebarViewProps {
	width: number;
	/** A right-click menu shown open over the sidebar. */
	menu?: ContextMenuState;
}

const FrameArgs = createContext<FrameProps | null>(null);

/**
 * The window around the sidebar: toolbar strip, the sidebar on the window
 * material, and the content panel with its hairlines and corner.
 */
const Window = () => {
	const args = useContext(FrameArgs);
	if (!args) return null;
	const { width, menu, ...props } = args;
	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				height: 520,
				width: width + 360,
				background: "var(--ctd-shell-gradient)",
				border: "1px solid var(--ctd-border)",
				borderRadius: 10,
				overflow: "hidden",
			}}
		>
			<div style={{ height: 46, flexShrink: 0 }} />
			<div style={{ display: "flex", flex: 1, minHeight: 0 }}>
				<div style={{ width, flexShrink: 0, background: "var(--ctd-nav-bg)" }}>
					<SidebarView {...props} />
					{menu && <ContextMenu menu={menu} onClose={noop} />}
				</div>
				<div
					style={{
						flex: 1,
						background: "var(--ctd-content-bg)",
						borderTop: "1px solid var(--ctd-border)",
						borderLeft: "1px solid var(--ctd-border)",
						borderTopLeftRadius: "var(--ctd-radius-panel)",
					}}
				/>
			</div>
		</div>
	);
};

const Frame = (args: FrameProps) => {
	const platform = useMemo(createWebPlatform, []);
	const router = useMemo(
		() =>
			createRouter({
				routeTree: createRootRoute({ component: Window }),
				history: createMemoryHistory(),
			}),
		[],
	);
	return (
		<PlatformProvider value={platform}>
			<FrameArgs.Provider value={args}>
				<RouterProvider router={router} />
			</FrameArgs.Provider>
		</PlatformProvider>
	);
};

const meta = {
	title: "Components/Organisms/Sidebar",
	component: Frame,
	parameters: { layout: "centered" },
	args: { ...BASE, width: 220 },
} satisfies Meta<typeof Frame>;

export default meta;
type Story = StoryObj<typeof meta>;

/** macOS desktop: no gear (Settings is ⌘, and the app menu). */
export const Default: Story = {};

export const WithShelves: Story = {
	args: { shelves: SHELVES, routes: routeRows(null) },
};

/** Books dragged from the grid, held over a shelf. */
export const DropTarget: Story = {
	args: {
		shelves: SHELVES.map((row, index) =>
			index === 0 ? { ...row, drop: { ...row.drop, over: true } } : row,
		),
		routes: routeRows(null),
	},
};

/** Ctrl (⌘) held: each row shows its shortcut's digit. */
export const ShortcutHints: Story = {
	args: { shelves: SHELVES, routes: routeRows(null), shortcutHints: true },
};

/** An update has downloaded: the footer row where the gear was. */
export const WithUpdate: Story = {
	args: {
		shelves: SHELVES,
		routes: routeRows(null),
		updateNotice: some({
			title: updateNoticeTitle("1.4.0"),
			onRestart: noop,
			menu: keys,
		}),
	},
};

/** Windows and Linux desktop keep the gear, under the update row. */
export const WithUpdateAndGear: Story = {
	args: {
		...WithUpdate.args,
		showSettingsButton: true,
	},
};

/** The browser: a labelled Sign out, and the gear. */
export const Web: Story = {
	args: {
		shelves: SHELVES.slice(0, 2),
		routes: routeRows("/"),
		showSettingsButton: true,
		session: {
			username: "reader",
			administrator: false,
			signOut: async () => {},
		},
	},
};

export const Renaming: Story = {
	args: {
		shelves: SHELVES,
		routes: routeRows(null),
		rename: {
			...BASE.rename,
			editing: some({ shelfId: "unread", draft: "Unread", error: null }),
		},
	},
};

export const Narrow: Story = {
	args: { ...WithUpdate.args, width: 150 },
};

export const Wide: Story = {
	args: { ...WithShelves.args, width: 280 },
};

/** Right-click on a shelf: Rename and Delete… replace the hover icons. */
export const ShelfMenu: Story = {
	args: {
		...WithShelves.args,
		menu: {
			x: 250,
			y: 340,
			label: "Shelf Reading Now",
			items: [
				{ id: "rename", label: "Rename", onSelect: noop },
				{ type: "separator", id: "rename-separator" },
				{ id: "delete", label: "Delete…", destructive: true, onSelect: noop },
			],
		},
	},
};

/** Right-click on the update row. */
export const UpdateMenu: Story = {
	args: {
		...WithUpdate.args,
		menu: {
			x: 240,
			y: 515,
			label: "Update actions",
			items: [{ id: "hide", label: "Hide Until Next Update", onSelect: noop }],
		},
	},
};
