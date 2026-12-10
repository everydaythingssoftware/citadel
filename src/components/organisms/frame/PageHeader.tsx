import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chip } from "@/components/ui";
import {
	FOLD_AT,
	HEADER_STATE,
	useHeaderCollapse,
	useToolbarLift,
} from "@/lib/hooks/use-header-collapse";
import {
	toolbarEdge,
	useScrollProgress,
} from "@/lib/hooks/use-scroll-progress";
import { crossedProgress, unitClamp } from "@/lib/scroll-progress";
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
	/** The page is about its subject (an author): the find row steps back. */
	quiet?: boolean;
}

/**
 * The page's name, where it sits, and its find row: the find field, the
 * filters, and Sort. The name is set large in the serif with where it sits
 * above it, on both platforms; on the Mac it folds into the toolbar on
 * scroll. Only the controls take each platform's shape.
 */
/**
 * How far the toolbar's compact title has slid in, following the scroll: as
 * the large title passes under the toolbar on a page that scrolls whole, or
 * over the first stretch of a page whose own region scrolls below it.
 */
const toolbarTitleProgress = (
	header: HTMLElement | null,
	slot: HTMLElement | null,
): number => {
	const title = header?.querySelector("h1");
	if (!header || !title || !slot) return 0;
	const region = header.parentElement?.querySelector<HTMLElement>(
		"[data-collapses-header]",
	);
	if (region) return unitClamp(region.scrollTop / FOLD_AT);
	const scroller = header.closest<HTMLElement>("[data-collapses-header]");
	return scroller === null
		? 0
		: crossedProgress(
				Math.max(toolbarEdge(slot), scroller.getBoundingClientRect().top),
				title.getBoundingClientRect(),
			);
};

export const PageHeader = (props: PageHeaderProps) => (
	<SharedPageHeader {...props} />
);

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

const SharedPageHeader = ({
	subtitle,
	filter,
	chips,
	controls,
	quiet = false,
}: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	const { frame, toolbarTitle } = useFrameSlots();
	const headerRef = useRef<HTMLElement>(null);
	const headerState = useHeaderCollapse(headerRef);
	useToolbarLift(headerState);
	const folded = headerState === HEADER_STATE.folded;
	const [compactTitle, setCompactTitle] = useState<HTMLElement | null>(null);
	useScrollProgress(compactTitle, () =>
		toolbarTitleProgress(headerRef.current, toolbarTitle),
	);
	return (
		<header
			ref={headerRef}
			className={frame === FRAME.windows ? styles.windows : styles.mac}
			data-collapsed={folded || undefined}
			data-quiet={quiet || undefined}
		>
			{/* Once the large title scrolls away, the toolbar names the page
			    beside Back, as a large navigation title folds on Apple's
			    platforms. The page's own h1 stays the heading. */}
			{toolbarTitle !== null &&
				createPortal(
					<span
						ref={setCompactTitle}
						className={styles.toolbarTitle}
						aria-hidden="true"
					>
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
						<div className={styles.subtitle}>{subtitle}</div>
					)}
				</div>
			</div>
			<FindRow
				placeholder={
					frame === FRAME.windows ? `Search ${title}` : `Find in ${title}`
				}
				filter={filter}
				chips={chips}
				controls={controls}
			/>
		</header>
	);
};

interface FindRowProps extends Omit<PageHeaderProps, "subtitle" | "quiet"> {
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
