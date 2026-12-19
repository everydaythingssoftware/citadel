import type { Meta, StoryObj } from "@storybook/react";
import {
	createMemoryHistory,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { TooltipProvider } from "@/components/ui";
import { emptySelection } from "@/lib/book-selection";
import { some } from "@/lib/option";
import { PlatformProvider } from "@/lib/platform/context";
import type { PlatformAdapter } from "@/lib/platform/types";
import { routeTree } from "@/routeTree.gen";
import { useBookSelectionStore } from "@/stores/book-selection/store";
import { LibraryState, useLibraryStore } from "@/stores/library/store";
import { useSettings } from "@/stores/settings/store";
import { useShelves } from "@/stores/shelves/store";
import { defaultUnreadFilter } from "@/lib/shelves";
import {
	desktopStoryPlatform,
	fakeStoryLibrary,
	makeStoryBooks,
	storyLists,
	storyLog,
	webStoryPlatform,
} from "./books-story-fixtures";

interface DemoProps {
	platform: PlatformAdapter;
	/** Where the window opens, e.g. "/?author_id=author-1". */
	start?: string;
}

/**
 * The whole window, every route included, over a small in-memory library:
 * the navigation as each platform's frame presents it.
 */
const Demo = ({ platform, start = "/" }: DemoProps) => {
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const desktop = platform.capabilities.supportsNativeWindows;
		const attributes = setTimeout(() => {
			const html = document.documentElement;
			html.dataset.platform = platform.os;
			html.dataset.runtime = desktop ? "desktop" : "web";
		});
		const books = makeStoryBooks(60, desktop);
		const lists = storyLists(books);
		useSettings.setState({
			libraryPaths: [
				{
					id: "lib-1",
					displayName: "Calibre Library",
					absolutePath: "/Users/reader/Calibre Library",
				},
			],
			activeLibraryId: "lib-1",
		});
		useShelves.setState({
			shelves: [
				{
					id: "builtin-unread",
					name: "Unread",
					filter: defaultUnreadFilter(),
				},
			],
			libraryId: "lib-1",
			loaded: true,
			loading: false,
			error: null,
		});
		useLibraryStore.setState({
			library: fakeStoryLibrary(books),
			libraryState: LibraryState.ready,
			libraryTotal: books.length,
			authors: lists.authors,
			series: lists.series,
			tags: lists.tags,
			publishers: [],
		});
		useBookSelectionStore.setState({
			selection: emptySelection,
			detailsBook: null,
			detailsOpen: false,
		});
		setReady(true);
		return () => clearTimeout(attributes);
	}, [platform]);
	const router = useMemo(
		() =>
			createRouter({
				routeTree,
				history: createMemoryHistory({ initialEntries: [start] }),
			}),
		[start],
	);
	if (!ready) return null;
	return (
		<PlatformProvider value={platform}>
			<TooltipProvider>
				<div style={{ position: "fixed", inset: 0 }}>
					<RouterProvider router={router} />
				</div>
			</TooltipProvider>
		</PlatformProvider>
	);
};

const meta: Meta<typeof Demo> = {
	title: "Navigation/Frames",
	component: Demo,
	parameters: { layout: "fullscreen" },
};
export default meta;

type Story = StoryObj<typeof Demo>;

const windowsDesktop = (): PlatformAdapter => {
	const platform = desktopStoryPlatform("windows");
	return {
		...platform,
		window: {
			...platform.window,
			captionButtons: some({
				minimize: storyLog("minimize"),
				toggleMaximize: storyLog("maximize"),
				close: storyLog("close"),
				onMaximizedChange: async (handler) => {
					handler(false);
					return () => {};
				},
			}),
		},
	};
};

/** The Mac app: unified toolbar, large title, labelled pull-downs. */
export const Mac: Story = {
	args: { platform: desktopStoryPlatform("macos") },
};

/** An author's page on the Mac: the parent, Authors, links up. */
export const MacAuthor: Story = {
	args: {
		platform: desktopStoryPlatform("macos"),
		start: "/?author_id=author-1&tag_id=3",
	},
};

/** The browser: the Mac's frame on every computer. */
export const Web: Story = {
	args: { platform: webStoryPlatform("windows") },
};

/** The Windows app: its own title bar, navigation pane, breadcrumb header. */
export const Windows: Story = {
	args: { platform: windowsDesktop() },
};

export const WindowsAuthor: Story = {
	args: {
		platform: windowsDesktop(),
		start: "/?author_id=author-1&tag_id=3",
	},
};
