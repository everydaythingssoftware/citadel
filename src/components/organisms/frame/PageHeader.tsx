import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";
import { FluentAdd } from "@/components/icons/FluentGlyphs";
import { AddBookButton } from "@/components/organisms/AddBook";
import { Chip } from "@/components/ui";
import {
	HEADER_STATE,
	useHeaderCollapse,
} from "@/lib/hooks/use-header-collapse";
import { FRAME } from "@/lib/platform/frame";
import { useFrameSlots } from "./FrameContext";
import { LibrarySearch } from "./LibrarySearch";
import styles from "./PageHeader.module.css";
import { usePageHeading } from "./usePageHeading";

export interface PageHeaderProps {
	/** A line under the name, such as who wrote a series. */
	subtitle?: ReactNode;
	/** Filter, after the find field. */
	filter?: ReactNode;
	/** Quick filters, after the filters already on. */
	chips?: ReactNode;
	/** At the end of the find row: Sort, Update shelf and the like. */
	controls?: ReactNode;
}

/**
 * The page's name, where it sits, and its find row: the find field, the
 * filters, and Sort. The Mac sets the name large in the serif with where it
 * sits above it, and folds it into the toolbar on scroll; Windows names the
 * page by its path, as Settings does.
 */
export const PageHeader = (props: PageHeaderProps) => {
	const { frame } = useFrameSlots();
	return frame === FRAME.windows ? (
		<WindowsPageHeader {...props} />
	) : (
		<MacPageHeader {...props} />
	);
};

const ParentChevron = () => (
	<svg
		width="9"
		height="9"
		viewBox="0 0 10 10"
		fill="none"
		aria-hidden="true"
		className={styles.parentChevron}
	>
		<path
			d="m3.5 1.5 3.5 3.5-3.5 3.5"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const MacPageHeader = ({
	subtitle,
	filter,
	chips,
	controls,
}: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	const { toolbarTitle } = useFrameSlots();
	const headerRef = useRef<HTMLElement>(null);
	const headerState = useHeaderCollapse(headerRef);
	const folded = headerState === HEADER_STATE.folded;
	return (
		<header
			ref={headerRef}
			className={styles.mac}
			data-collapsed={folded || undefined}
		>
			{/* Once the large title scrolls away, the toolbar names the page
			    beside Back, as a large navigation title folds on Apple's
			    platforms. The page's own h1 stays the heading. */}
			{headerState !== HEADER_STATE.open &&
				toolbarTitle !== null &&
				createPortal(
					<span className={styles.toolbarTitle} aria-hidden="true">
						{title}
					</span>,
					toolbarTitle,
				)}
			<div className={styles.titleFold} inert={folded}>
				<div className={styles.titleBlock}>
					{parent.isSome && (
						<Link to={parent.value.path} className={styles.parent}>
							{parent.value.label}
							<ParentChevron />
						</Link>
					)}
					<h1 className={styles.macTitle}>{title}</h1>
					{subtitle !== undefined && (
						<p className={styles.subtitle}>{subtitle}</p>
					)}
				</div>
			</div>
			<FindRow
				placeholder={`Find in ${title}`}
				filter={filter}
				chips={chips}
				controls={controls}
			/>
		</header>
	);
};

const WindowsPageHeader = ({
	subtitle,
	filter,
	chips,
	controls,
}: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	return (
		<header className={styles.windows}>
			<div className={styles.windowsTop}>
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
				<div className={styles.commandBar}>
					<AddBookButton className={styles.command} glyph={<FluentAdd />} />
				</div>
			</div>
			{subtitle !== undefined && (
				<p className={styles.windowsSubtitle}>{subtitle}</p>
			)}
			<FindRow
				placeholder={`Search ${title}`}
				filter={filter}
				chips={chips}
				controls={controls}
			/>
		</header>
	);
};

interface FindRowProps extends Omit<PageHeaderProps, "subtitle"> {
	placeholder: string;
}

/** The find field, the filters on, the quick filters, then Sort. */
const FindRow = ({ placeholder, filter, chips, controls }: FindRowProps) => {
	const { search } = useFrameSlots();
	return (
		<div className={styles.findRow}>
			{search !== null && (
				<LibrarySearch
					search={search}
					placeholder={placeholder}
					className={styles.find}
				/>
			)}
			{(filter !== undefined ||
				chips !== undefined ||
				(search?.filters.length ?? 0) > 0) && (
				<div className={styles.chips}>
					{filter}
					{search?.filters.map((on) => (
						<Chip
							key={on.key}
							label={on.text}
							accessibleLabel={on.label}
							pressed
							onToggle={on.onRemove}
						/>
					))}
					{chips}
				</div>
			)}
			{controls !== undefined && (
				<div className={styles.controls}>{controls}</div>
			)}
		</div>
	);
};
