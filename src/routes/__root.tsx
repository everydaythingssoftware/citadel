import {
	createRootRoute,
	Outlet,
	type ParsedLocation,
	useRouterState,
} from "@tanstack/react-router";
import { useBookDisplay } from "@/stores/library-view/book-display";
import clsx from "clsx";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useLayoutEffect,
	useMemo,
	useState,
} from "react";
import { FluentNavigation } from "@/components/icons/FluentGlyphs";
import { NavigationProgress } from "@/components/atoms/NavigationProgress";
import { F7SidebarLeft } from "@/components/icons/F7SidebarLeft";
import { BookUploads } from "@/components/organisms/BookUploads";
import { FrameContext } from "@/components/organisms/frame/FrameContext";
import {
	MacToolbar,
	WindowsTitleBar,
} from "@/components/organisms/frame/Toolbars";
import { MenuCommandHost } from "@/components/organisms/MenuCommandHost";
import { Sidebar } from "@/components/organisms/Sidebar";
import { IconButton, Tooltip } from "@/components/ui";
import { useAppKeymap } from "@/lib/hooks/use-app-keymap";
import { useFrame } from "@/lib/hooks/use-frame";
import { HEADER_SCROLLER } from "@/lib/hooks/use-header-collapse";
import { useHistoryButtons } from "@/lib/hooks/use-history-buttons";
import { useLibrarySearch } from "@/lib/hooks/use-library-search";
import { useRouteDocumentTitle } from "@/lib/hooks/use-document-title";
import { SHELL_SIDEBAR_ATTRIBUTE } from "@/lib/hooks/use-book-grid-layout";
import { ResizeEdge, useEdgeResize } from "@/lib/hooks/use-edge-resize";
import { useNativeThemeSync } from "@/lib/hooks/use-native-theme-sync";
import { useNavigationPending } from "@/lib/hooks/use-navigation-pending";
import { usePrefersReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { useSwipeToClose } from "@/lib/hooks/use-swipe-to-close";
import { useWindowChromeState } from "@/lib/hooks/use-window-chrome-state";
import { useWindowShortcuts } from "@/lib/hooks/use-window-shortcuts";
import { useWindowWidth } from "@/lib/hooks/use-window-width";
import { some } from "@/lib/option";
import { FRAME } from "@/lib/platform/frame";
import { usePlatform } from "@/lib/platform/context";
import { useSidebar, useSidebarWidth } from "@/stores/sidebar/store";
import classes from "./root.module.css";

interface SidebarToggleProps {
	open: boolean;
	onToggle: () => void;
	className?: string;
	/** Windows draws the pane's toggle as a hamburger, as NavigationView does. */
	glyph?: ReactNode;
}

const SidebarToggle = ({
	open,
	onToggle,
	className,
	glyph = <F7SidebarLeft aria-hidden="true" />,
}: SidebarToggleProps) => {
	const label = open ? "Hide sidebar" : "Show sidebar";
	return (
		<Tooltip label={label}>
			<IconButton
				aria-label={label}
				aria-expanded={open}
				className={clsx(classes.sidebarToggle, className)}
				onClick={onToggle}
			>
				{glyph}
			</IconButton>
		</Tooltip>
	);
};

const Root = () => {
	// The phone sidebar belongs to the visit it was opened on: going anywhere
	// closes it, including Back to the same page. Each navigation parses a new
	// location, so comparing the object (not the URL) tells visits apart.
	const [mobileOpenedOn, setMobileOpenedOn] = useState<ParsedLocation | null>(
		null,
	);
	const desktopOpened = useSidebar((s) => s.visible);
	const toggleSidebar = useSidebar((s) => s.toggleSidebar);
	const resize = useEdgeResize(useSidebarWidth, {
		edge: ResizeEdge.right,
		label: "Resize sidebar",
		containerWidth: some(useWindowWidth()),
	});
	const { location } = useRouterState();
	useRouteDocumentTitle();
	const platform = usePlatform();
	const mobileOpened = mobileOpenedOn === location;
	const closeMobile = useCallback(() => setMobileOpenedOn(null), []);
	const sidebarSwipe = useSwipeToClose({
		edge: "left",
		enabled: mobileOpened,
		onClose: closeMobile,
		reducedMotion: usePrefersReducedMotion(),
	});
	// A page whose data comes back within a frame or two shows no bar.
	const navigationPending = useNavigationPending(50);
	useNativeThemeSync();
	useWindowChromeState();
	// Self-disables in the settings window (/settings pathname check inside).
	useAppKeymap();
	useWindowShortcuts();
	const frame = useFrame();
	// Popovers are portalled out of the shell; they read the frame here.
	useLayoutEffect(() => {
		document.documentElement.dataset.frame = frame;
	}, [frame]);
	// Read books fade everywhere a cover shows, while the view option is on.
	const fadeRead = useBookDisplay((s) => s.fadeRead);
	useLayoutEffect(() => {
		document.documentElement.toggleAttribute("data-fade-read", fadeRead);
	}, [fadeRead]);
	const history = useHistoryButtons();
	// A browser has Back and Forward of its own; the app's are the desktop's.
	const nativeHistory = platform.capabilities.supportsNativeWindows
		? history
		: null;
	const search = useLibrarySearch();
	const [toolbarTitle, setToolbarTitle] = useState<HTMLElement | null>(null);
	const [toolbarActions, setToolbarActions] = useState<HTMLElement | null>(
		null,
	);
	const frameSlots = useMemo(
		() => ({ frame, toolbarTitle, toolbarActions, search }),
		[frame, toolbarTitle, toolbarActions, search],
	);

	// The desktop settings window loads /settings in its own webview; it
	// brings its own full-window layout and must not inherit the library
	// chrome (toolbar, sidebar, Add Book). On the web, Settings is a page of
	// the app like any other.
	if (
		platform.capabilities.supportsNativeWindows &&
		location.pathname.startsWith("/settings")
	) {
		return <Outlet />;
	}

	return (
		<FrameContext.Provider value={frameSlots}>
			<div
				className={classes.shell}
				data-frame={frame}
				data-sidebar-open={desktopOpened || undefined}
				data-sidebar-resizing={resize.resizing || undefined}
				data-mobile-sidebar-open={mobileOpened || undefined}
				style={{ "--sidebar-width": `${resize.width}px` } as CSSProperties}
			>
				<header className={classes.header} data-tauri-drag-region>
					{frame === FRAME.windows ? (
						<WindowsTitleBar
							sidebarToggle={
								<>
									<SidebarToggle
										open={mobileOpened}
										className={clsx(classes.windowsToggle, classes.mobileOnly)}
										glyph={<FluentNavigation />}
										onToggle={() =>
											setMobileOpenedOn(mobileOpened ? null : location)
										}
									/>
									<SidebarToggle
										open={desktopOpened}
										className={clsx(classes.windowsToggle, classes.desktopOnly)}
										glyph={<FluentNavigation />}
										onToggle={toggleSidebar}
									/>
								</>
							}
							history={nativeHistory}
							captionButtons={platform.window.captionButtons}
							toolbarTitleRef={setToolbarTitle}
							toolbarActionsRef={setToolbarActions}
						/>
					) : (
						<MacToolbar
							sidebarToggles={
								<>
									<SidebarToggle
										open={mobileOpened}
										className={classes.mobileOnly}
										onToggle={() =>
											setMobileOpenedOn(mobileOpened ? null : location)
										}
									/>
									<SidebarToggle
										open={desktopOpened}
										className={classes.desktopOnly}
										onToggle={toggleSidebar}
									/>
								</>
							}
							history={nativeHistory}
							toolbarTitleRef={setToolbarTitle}
							toolbarActionsRef={setToolbarActions}
						/>
					)}
				</header>

				<div className={classes.body}>
					<nav
						ref={sidebarSwipe.panelRef}
						className={classes.nav}
						aria-label="Sidebar"
						{...{ [SHELL_SIDEBAR_ATTRIBUTE]: "" }}
					>
						<div className={classes.navInner}>
							<Sidebar />
						</div>
						<div className={classes.resizer} {...resize.handleProps} />
					</nav>
					{mobileOpened && (
						<button
							type="button"
							tabIndex={-1}
							aria-label="Close sidebar"
							ref={sidebarSwipe.scrimRef}
							className={classes.scrim}
							onClick={closeMobile}
						/>
					)}

					<main className={classes.main}>
						<NavigationProgress visible={navigationPending} />
						<div
							className={clsx(classes.content, "ctd-scroller")}
							{...HEADER_SCROLLER}
						>
							<Outlet />
						</div>
					</main>
				</div>
			</div>
			<BookUploads />
			<MenuCommandHost />
		</FrameContext.Provider>
	);
};

export const Route = createRootRoute({
	component: Root,
});
