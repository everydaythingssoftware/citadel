import type { Meta, StoryObj } from "@storybook/react";
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { userEvent, within } from "storybook/test";
import { MenuCommandHost } from "@/components/organisms/MenuCommandHost";
import { emptySelection } from "@/lib/book-selection";
import { none, some } from "@/lib/option";
import { PlatformProvider } from "@/lib/platform/context";
import type { OperatingSystem } from "@/lib/platform/os";
import type {
	MenuAdapter,
	MenuCommand,
	PlatformAdapter,
} from "@/lib/platform/types";
import { useBookSelectionStore } from "@/stores/book-selection/store";
import { LibraryState, useLibraryStore } from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { Books } from "./Books";
import {
	desktopStoryPlatform,
	fakeStoryLibrary,
	makeStoryBooks,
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

interface FrameProps {
	platform: PlatformAdapter;
	count: number;
	readOnly?: boolean;
}

const Frame = ({ platform, count, readOnly = false }: FrameProps) => {
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const desktop = platform.capabilities.supportsNativeWindows;
		const html = document.documentElement;
		html.dataset.platform = platform.os;
		html.dataset.runtime = desktop ? "desktop" : "web";
		html.dataset.frame = platform.os === "windows" ? "windows" : "mac";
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
			query: "",
			hideRead: false,
			activeShelfId: null,
		});
		useLibraryStore.setState({
			library,
			libraryState: LibraryState.ready,
			libraryTotal: count,
			series: [],
			authors: [],
		});
		setReady(true);
	}, [platform, count, readOnly]);
	const router = useMemo(
		() =>
			createRouter({
				routeTree: createRootRoute({
					component: () => (
						<>
							<Books route={{}} />
							<MenuCommandHost />
						</>
					),
				}),
				history: createMemoryHistory(),
			}),
		[],
	);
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
export const Desktop: Story = {
	args: { platform: desktopPlatform("macos"), count: 1204 },
};

/** Windows' frame and file-manager naming. */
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

/** F opens Filter, and typing finds fields and values together. */
export const FilterByTyping: Story = {
	args: { platform: desktopPlatform("macos"), count: 240 },
	play: async () => {
		await userEvent.keyboard("f");
		const search = await within(document.body).findByRole("combobox", {
			name: "Filter by",
		});
		await userEvent.type(search, "un");
	},
};

/** ⇧-clicking a third book selects three: the bar floats over the books. */
const selectThree: Story["play"] = async () => {
	const books = await within(document.body).findAllByRole("option");
	// The cover, on its tile, takes the clicks.
	const [first, , third] = books.map(
		(book) => book.firstElementChild?.firstElementChild,
	);
	if (!first || !third) return;
	const user = userEvent.setup();
	await user.keyboard("{Shift>}");
	await user.click(first);
	await user.click(third);
	await user.keyboard("{/Shift}");
};

export const BulkBar: Story = {
	args: { platform: desktopPlatform("macos"), count: 240 },
	play: selectThree,
};

/**
 * The keys drive the grid: a ring round the cursor's tile, no fill. Three
 * books selected first, then Escape keeps the cursor and drops the plates;
 * ⇧→ selects again, so one tile is selected and focused at once.
 */
const keyboardCursor =
	(selectedToo: boolean): Story["play"] =>
	async (context) => {
		await selectThree?.(context);
		const user = userEvent.setup();
		await user.keyboard("{ArrowRight}{Escape}");
		if (selectedToo) await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
	};

export const FocusOnly: Story = {
	args: { platform: desktopPlatform("macos"), count: 240 },
	play: keyboardCursor(false),
};

export const SelectedAndFocused: Story = {
	args: { platform: desktopPlatform("macos"), count: 240 },
	play: keyboardCursor(true),
};

/**
 * A filter chosen from the Filter menu: a chip, with Clear and Save…, and
 * under the books a line saying how many it hides, with Clear filters.
 */
const chooseUnread: Story["play"] = async () => {
	const page = within(document.body);
	await userEvent.click(await page.findByRole("button", { name: /^Filter/ }));
	await userEvent.keyboard("unread");
	await userEvent.click(
		await page.findByRole("option", { name: "Status is Unread" }),
	);
};

export const Filtered: Story = {
	args: { platform: desktopPlatform("macos"), count: 24 },
	play: chooseUnread,
};
