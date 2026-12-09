import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { FluentAdd } from "@/components/icons/FluentGlyphs";
import { AddBookButton } from "@/components/organisms/AddBook";
import { FRAME } from "@/lib/platform/frame";
import { useFrameSlots } from "./FrameContext";
import styles from "./PageHeader.module.css";
import { usePageHeading } from "./usePageHeading";

export interface PageHeaderProps {
	/** A line under the name, such as how many books show. */
	subtitle?: string;
	/** The page's view controls: Sort, Filter and the like. */
	controls?: ReactNode;
}

/**
 * The page's name, where it sits and what it can show, as the frame around
 * it presents them: a large title with its parent above and the controls in
 * the toolbar on the Mac; a breadcrumb and a command bar on Windows.
 */
export const PageHeader = (props: PageHeaderProps) => {
	const { frame } = useFrameSlots();
	return frame === FRAME.windows ? (
		<WindowsPageHeader {...props} />
	) : (
		<MacPageHeader {...props} />
	);
};

const MacPageHeader = ({ subtitle, controls }: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	const { toolbarItems, toolbarTitle } = useFrameSlots();
	return (
		<header className={styles.mac}>
			{/* As Finder and Music title a window: beside Back, with where it
			    sits under it. The large title below is for narrow windows. */}
			{toolbarTitle !== null &&
				createPortal(
					<div className={styles.toolbarHeading} data-tauri-drag-region>
						<h1 className={styles.toolbarTitle}>{title}</h1>
						{parent.isSome && (
							<Link to={parent.value.path} className={styles.toolbarParent}>
								{parent.value.label}
							</Link>
						)}
					</div>,
					toolbarTitle,
				)}
			{parent.isSome && (
				<Link to={parent.value.path} className={styles.parent}>
					{parent.value.label}
				</Link>
			)}
			<h1 className={styles.macTitle}>{title}</h1>
			{subtitle !== undefined && <p className={styles.subtitle}>{subtitle}</p>}
			{/* A narrow window has no room in the toolbar: the controls sit
			    under the title instead. */}
			{controls !== undefined && (
				<div className={styles.narrowControls}>{controls}</div>
			)}
			{controls !== undefined &&
				toolbarItems !== null &&
				createPortal(
					<div className={styles.toolbarGroup}>{controls}</div>,
					toolbarItems,
				)}
		</header>
	);
};

const WindowsPageHeader = ({ subtitle, controls }: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	return (
		<header className={styles.windows}>
			<nav aria-label="Breadcrumb" className={styles.crumbs}>
				{parent.isSome && (
					<>
						<Link to={parent.value.path} className={styles.crumb}>
							{parent.value.label}
						</Link>
						<span className={styles.crumbSeparator} aria-hidden="true">
							›
						</span>
					</>
				)}
				<h1 className={styles.windowsTitle} aria-current="page">
					{title}
				</h1>
			</nav>
			<div className={styles.commandRow}>
				<div className={styles.commandBar}>
					<AddBookButton className={styles.command} glyph={<FluentAdd />} />
					{controls}
				</div>
				{subtitle !== undefined && (
					<span className={styles.windowsSubtitle}>{subtitle}</span>
				)}
			</div>
		</header>
	);
};
