import type { Meta, StoryObj } from "@storybook/react";
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { MenuCommandHost } from "@/components/organisms/MenuCommandHost";
import { emptySelection } from "@/lib/book-selection";
import { none, some } from "@/lib/option";
import { PlatformProvider } from "@/lib/platform/context";
import type { OperatingSystem } from "@/lib/platform/os";
import type { SmartShelf } from "@/lib/platform/settings/types";
import type {
	MenuAdapter,
	MenuCommand,
	PlatformAdapter,
} from "@/lib/platform/types";
import { useBookSelectionStore } from "@/stores/book-selection/store";
import { LibraryState, useLibraryStore } from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { useSettings } from "@/stores/settings/store";
import { bookPageStoryRoutes } from "./book-page-story-routes";
import {
	desktopStoryPlatform,
	fakeStoryLibrary,
	makeStoryBooks,
	STORY_AUTHORS,
	STORY_TAGS,
	storyLog,
	webStoryPlatform as webPlatform,
} from "./books-story-fixtures";

/**
 * The macOS menu bar, faked: what the window pushes is logged, and
 * `window.storyMenu("undo")` chooses an item, as clicking it in the menu
 * bar would.
 */
const fakeMenuBar: MenuAdapter = {
	onCommand: async (handler) => {
		(window as { storyMenu?: (command: MenuCommand) => void }).storyMenu =
			handler;
		return () => {};
	},
	setState: storyLog("menu bar"),
};

const desktopPlatform = (os: OperatingSystem): PlatformAdapter => ({
	...desktopStoryPlatform(os),
	menu: os === "macos" ? some(fakeMenuBar) : none(),
});

/** A shelf of Kazuo Ishiguro's books, for the shelf page's story. */
const STORY_SHELF: SmartShelf = {
	id: "ishiguro",
	name: "Ishiguro",
	filter: {
		query: "",
		sortOrder: "nameAz",
		hideRead: false,
		authorIds: ["5"],
		libraryId: "lib-1",
	},
};

interface FrameProps {
	platform: PlatformAdapter;
	count: number;
	readOnly?: boolean;
	/** The page the story opens on, as a URL; All Books when left out. */
	url?: string;
}

const Frame = ({
	platform,
	count,
	readOnly = false,
	url = "/",
}: FrameProps) => {
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const desktop = platform.capabilities.supportsNativeWindows;
		document.documentElement.dataset.platform = platform.os;
		document.documentElement.dataset.runtime = desktop ? "desktop" : "web";
		const library = fakeStoryLibrary(makeStoryBooks(count, desktop), {
			readOnly,
		});
		useBookSelectionStore.setState({
			selection: emptySelection,
			detailsOpen: false,
		});
		// The default grid, whatever another story or the saved prefs left.
		useLibraryView.setState({
			view: "grid",
			sortOrder: "authorAz",
			hideRead: false,
		});
		useSettings.setState({
			libraryPaths: [
				{
					id: "lib-1",
					displayName: "Calibre Library",
					absolutePath: "/Users/reader/Calibre Library",
				},
			],
			activeLibraryId: "lib-1",
			smartShelves: [STORY_SHELF],
		});
		useLibraryStore.setState({
			library,
			libraryState: LibraryState.ready,
			libraryTotal: count,
			series: [],
			authors: STORY_AUTHORS,
			tags: STORY_TAGS,
		});
		setReady(true);
	}, [platform, count, readOnly]);
	const router = useMemo(() => {
		const root = createRootRoute({
			component: () => (
				<>
					<Outlet />
					<MenuCommandHost />
				</>
			),
		});
		return createRouter({
			routeTree: root.addChildren(bookPageStoryRoutes(root)),
			history: createMemoryHistory({ initialEntries: [url] }),
		});
	}, [url]);
	if (!ready) return null;
	return (
		<PlatformProvider value={platform}>
			<div style={{ position: "fixed", inset: 0, display: "flex" }}>
				<div style={{ flex: 1, minWidth: 0 }}>
					<RouterProvider router={router} />
				</div>
			</div>
		</PlatformProvider>
	);
};

const meta: Meta<typeof Frame> = {
	title: "Components/Pages/Books",
	component: Frame,
	parameters: { layout: "fullscreen" },
};
export default meta;

type Story = StoryObj<typeof Frame>;

/**
 * A click shows the book's details, ⌘-click and ⇧-click select without
 * them, a double-click opens the file, ⌘A selects all. Edit > Undo is the
 * faked menu bar (`window.storyMenu`).
 */
export const MacDesktop: Story = {
	args: { platform: desktopPlatform("macos"), count: 1204 },
};

export const WindowsDesktop: Story = {
	args: { platform: desktopPlatform("windows"), count: 240 },
};

/**
 * The same clicks; a double-click downloads the file, and right-click
 * offers Download. Read-only, so nothing here can be marked finished.
 */
export const Web: Story = {
	args: { platform: webPlatform("macos"), count: 1204, readOnly: true },
};

export const OneBook: Story = {
	args: { platform: desktopPlatform("macos"), count: 1 },
};

/**
 * One author's page: the name is the heading, and a tag the viewer added
 * (it came by URL) sits in the search field as a token that can be removed.
 */
export const AuthorWithTagFilter: Story = {
	args: {
		platform: desktopPlatform("macos"),
		count: 240,
		url: "/authors/2?tags=%5B2%5D",
	},
};

/**
 * A shelf's page changed for the moment: its saved author is a fixed
 * token, the added tag a removable one, and a different sort order makes
 * three changes. Update shelf, Revert and Save as new shelf… are offered.
 */
export const CustomisedShelf: Story = {
	args: {
		platform: desktopPlatform("macos"),
		count: 240,
		url: "/shelves/ishiguro?tags=%5B1%5D&sort=addedNewest&q=the",
	},
};

/** The same shelf as saved: nothing to update, so no shelf buttons. */
export const Shelf: Story = {
	args: {
		platform: desktopPlatform("macos"),
		count: 240,
		url: "/shelves/ishiguro",
	},
};

/** An author id the library doesn't have. */
export const UnknownAuthor: Story = {
	args: {
		platform: desktopPlatform("macos"),
		count: 240,
		url: "/authors/999",
	},
};
