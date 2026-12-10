import { Link } from "@tanstack/react-router";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chip } from "@/components/ui";
import {
	HEADER_STATE,
	useHeaderCollapse,
	useToolbarLift,
} from "@/lib/hooks/use-header-collapse";
import {
	toolbarEdge,
	useScrollProgress,
	useScrollStyle,
} from "@/lib/hooks/use-scroll-progress";
import { crossedProgress, unitClamp } from "@/lib/scroll-progress";
import { FRAME } from "@/lib/platform/frame";
import { useFrameSlots } from "./FrameContext";
import { LibrarySearch } from "./LibrarySearch";
import styles from "./PageHeader.module.css";
import { usePageHeading } from "./usePageHeading";

/** A step in the trail above the page's name, e.g. Authors, then an author. */
export interface Crumb {
	label: string;
	to: string;
	search?: Record<string, string | number>;
}

export interface PageHeaderProps {
	/** Where the page sits, in place of its section: Authors › Cixin Liu. */
	trail?: Crumb[];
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

/** How far the title has folded, 0 to 1, read by the header and its page. */
const TITLE_FOLD = "--ctd-title-fold";
/** The title's full height, which the fold takes from the header. */
const TITLE_HEIGHT = "--ctd-title-height";
/** The header's height, as it folds. */
const HEADER_HEIGHT = "--ctd-page-header-height";
/** The room the title keeps as it folds; "none" until it starts to. */
const TITLE_ROOM = "--ctd-title-room";

/** The page's own scrolling region below the header, if it has one. */
const ownRegion = (header: HTMLElement): HTMLElement | null =>
	header.parentElement?.querySelector<HTMLElement>("[data-collapses-header]") ??
	null;

/**
 * How far the large title has folded, 0 to 1, on a page whose own region
 * scrolls below the header: it folds over the region's first stretch of
 * scroll, as tall as the title, so it moves with the scroll.
 */
const titleFold = (
	header: HTMLElement | null,
	block: HTMLElement | null,
): { progress: number; height: number } => {
	const region = header ? ownRegion(header) : null;
	const height = block?.offsetHeight ?? 0;
	return region === null || height === 0
		? { progress: 0, height }
		: { progress: unitClamp(region.scrollTop / height), height };
};

/**
 * How far the toolbar's compact title has slid in, following the scroll:
 * over the second half of the large title's fold, or as it passes under
 * the toolbar on a page that scrolls whole.
 */
const toolbarTitleProgress = (
	header: HTMLElement | null,
	block: HTMLElement | null,
	slot: HTMLElement | null,
): number => {
	const title = header?.querySelector("h1");
	if (!header || !title || !slot) return 0;
	if (ownRegion(header) !== null)
		return unitClamp(titleFold(header, block).progress * 2 - 1);
	const scroller = header.closest<HTMLElement>("[data-collapses-header]");
	return scroller === null
		? 0
		: crossedProgress(
				Math.max(toolbarEdge(slot), scroller.getBoundingClientRect().top),
				title.getBoundingClientRect(),
			);
};

/**
 * The page's name, where it sits, and its find row: the find field, the
 * filters, and Sort. The name is set large in the serif with where it sits
 * above it, on both platforms; on the Mac it folds into the toolbar on
 * scroll. Only the controls take each platform's shape.
 */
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
	trail,
	subtitle,
	filter,
	chips,
	controls,
	quiet = false,
}: PageHeaderProps) => {
	const { title, parent } = usePageHeading();
	const crumbs: Crumb[] =
		trail ??
		(parent.isSome
			? [{ label: parent.value.label, to: parent.value.path }]
			: []);
	const { frame, toolbarTitle } = useFrameSlots();
	const headerRef = useRef<HTMLElement>(null);
	const [block, setBlock] = useState<HTMLDivElement | null>(null);
	const [page, setPage] = useState<HTMLElement | null>(null);
	const setHeader = useCallback((element: HTMLElement | null) => {
		headerRef.current = element;
		setPage(element?.parentElement ?? null);
	}, []);
	const headerState = useHeaderCollapse(headerRef);
	useToolbarLift(headerState);
	const folded = headerState === HEADER_STATE.folded;
	// The page reads the fold too: its region gives back the room the title
	// gives up, so the books move with the scroll and no faster.
	// Measured again as the title block changes size (a trail or byline
	// arriving), so the fold never clips it.
	useScrollStyle(
		page,
		() => {
			const { progress, height } = titleFold(headerRef.current, block);
			return {
				[TITLE_FOLD]: progress.toFixed(3),
				[TITLE_HEIGHT]: `${height}px`,
				// Unfolded, nothing clips the title, whatever it last measured.
				[TITLE_ROOM]:
					progress === 0 ? "none" : `${(height * (1 - progress)).toFixed(1)}px`,
				// Where the page's own layers (the details drawer) start, below
				// the header and its find row.
				[HEADER_HEIGHT]: `${headerRef.current?.offsetHeight ?? 0}px`,
			};
		},
		undefined,
		block,
	);
	const [compactTitle, setCompactTitle] = useState<HTMLElement | null>(null);
	useScrollProgress(compactTitle, () =>
		toolbarTitleProgress(headerRef.current, block, toolbarTitle),
	);
	return (
		<header
			ref={setHeader}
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
				<div ref={setBlock} className={styles.titleBlock}>
					{crumbs.length > 0 && (
						<nav aria-label="Where this is" className={styles.trail}>
							{crumbs.map((crumb) => (
								<Link
									key={crumb.label}
									to={crumb.to}
									search={crumb.search}
									className={styles.parent}
								>
									{crumb.label}
									<ParentChevron />
								</Link>
							))}
						</nav>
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
