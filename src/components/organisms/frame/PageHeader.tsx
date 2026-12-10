import { SETTLE_EVENT } from "@/components/debug/ScrollDebug";
import { Link, useRouterState } from "@tanstack/react-router";
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { Chip } from "@/components/ui";
import {
	HEADER_STATE,
	useHeaderCollapse,
	useToolbarLift,
} from "@/lib/hooks/use-header-collapse";
import {
	SCROLL_PROGRESS,
	toolbarEdge,
	useScrollStyle,
} from "@/lib/hooks/use-scroll-progress";
import {
	crossedProgress,
	foldRoom,
	settledScroll,
	unitClamp,
} from "@/lib/scroll-progress";
import { useFindRowCrowded } from "@/lib/hooks/use-find-row-crowded";
import { useFrameSlots } from "./FrameContext";
import { LibrarySearch } from "./LibrarySearch";
import styles from "./PageHeader.module.css";
import { usePageHeading } from "./usePageHeading";

/** A step in the trail above the page's name, e.g. Authors, then an author. */
export interface Crumb {
	label: string;
	to: string;
	search?: Record<string, string | number | (string | number)[]>;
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
	/** A route filter a quick chip already shows, so it shows once. */
	shownAsChips?: readonly { scope: string; text: string }[];
}

/** How far the title has folded, 0 to 1, read by the header and its page. */
const TITLE_FOLD = "--ctd-title-fold";
/** The title's full height, which the fold takes from the header. */
const TITLE_HEIGHT = "--ctd-title-height";
/** Room a short region adds at its end, so its title can fold all the way. */
const TITLE_SLACK = "--ctd-title-slack";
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
	nameInToolbar: boolean,
): number => {
	if (nameInToolbar) return 1;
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
	shownAsChips,
}: PageHeaderProps) => {
	// All Books is named in the toolbar alone: the library opens on its
	// covers. Every other page, a shelf included, keeps its large title.
	const { title, parent, allBooks: nameInToolbar } = usePageHeading();
	const crumbs: Crumb[] =
		trail ??
		(parent.isSome
			? [{ label: parent.value.label, to: parent.value.path }]
			: []);
	const { toolbarTitle } = useFrameSlots();
	const headerRef = useRef<HTMLElement>(null);
	const [block, setBlock] = useState<HTMLDivElement | null>(null);
	const [page, setPage] = useState<HTMLElement | null>(null);
	const setHeader = useCallback((element: HTMLElement | null) => {
		headerRef.current = element;
		setPage(element?.parentElement ?? null);
	}, []);
	// A new page can arrive with its region at the top and no scroll to say
	// so: measure again on every visit, or the last page's fold lingers.
	const href = useRouterState({ select: (state) => state.location.href });
	const headerState = useHeaderCollapse(headerRef, href);
	useToolbarLift(headerState);
	const folded = headerState === HEADER_STATE.folded;
	// The page reads the fold too: its region gives back the room the title
	// gives up, so the books move with the scroll and no faster.
	// Measured again as the title block changes size (a trail or byline
	// arriving), so the fold never clips it.
	// A new visit starts without the last page's added room.
	// biome-ignore lint/correctness/useExhaustiveDependencies: cleared on each visit
	useEffect(() => {
		page?.style.removeProperty(TITLE_SLACK);
	}, [page, href]);
	useScrollStyle(
		page,
		() => {
			const { progress, height } = titleFold(headerRef.current, block);
			const region = headerRef.current ? ownRegion(headerRef.current) : null;
			const slack =
				region === null
					? 0
					: foldRoom(
							{
								scrollHeight: region.scrollHeight,
								clientHeight: region.clientHeight,
								added:
									Number.parseFloat(
										page?.style.getPropertyValue(TITLE_SLACK) ?? "",
									) || 0,
							},
							height,
						);
			return {
				[TITLE_SLACK]: `${slack}px`,
				[TITLE_FOLD]: progress.toFixed(3),
				[TITLE_HEIGHT]: `${height}px`,
				// Unfolded, nothing clips the title, whatever it last measured.
				[TITLE_ROOM]:
					progress === 0 ? "none" : `${(height * (1 - progress)).toFixed(1)}px`,
			};
		},
		href,
		block,
	);
	const [compactTitle, setCompactTitle] = useState<HTMLElement | null>(null);
	useScrollStyle(
		compactTitle,
		() => {
			const progress = toolbarTitleProgress(
				headerRef.current,
				block,
				toolbarTitle,
				nameInToolbar,
			);
			return {
				[SCROLL_PROGRESS]: progress.toFixed(3),
				// WebKit can leave a faded title painted under the toolbar's
				// blur after its opacity reaches 0; hidden, nothing is painted.
				visibility: progress === 0 ? "hidden" : "visible",
			};
		},
		`${href}|${nameInToolbar}`,
	);
	useTitleSettle(headerRef, block, href);
	return (
		<header
			ref={setHeader}
			className={styles.mac}
			data-collapsed={folded || undefined}
			data-quiet={quiet || undefined}
			data-name-in-toolbar={nameInToolbar || undefined}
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
			{nameInToolbar ? (
				<h1 className={styles.hiddenTitle}>{title}</h1>
			) : (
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
			)}
			<FindRow
				placeholder={`Find in ${title}`}
				filter={filter}
				chips={chips}
				controls={controls}
				shownAsChips={shownAsChips}
			/>
		</header>
	);
};

/** How long the scroll rests before a part-folded title settles. */
const SETTLE_AFTER_MS = 700;

/**
 * Once the page's region stops scrolling with its large title part-folded,
 * the title eases the rest of the way open or folded, whichever is nearer,
 * so the page never rests with both titles half showing.
 */
const useTitleSettle = (
	headerRef: RefObject<HTMLElement | null>,
	block: HTMLElement | null,
	visit: string,
) => {
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new visit can bring a new region
	useEffect(() => {
		const header = headerRef.current;
		const region = header ? ownRegion(header) : null;
		if (!region || !block) return;
		let timer = 0;
		const settle = () => {
			const top = settledScroll(region.scrollTop, block.offsetHeight);
			window.dispatchEvent(
				new CustomEvent(SETTLE_EVENT, {
					detail: { from: region.scrollTop, fold: block.offsetHeight, to: top },
				}),
			);
			if (top === undefined) return;
			const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
			region.scrollTo({ top, behavior: still ? "auto" : "smooth" });
		};
		// Waits on the scroll alone: a press can end where no pointerup
		// arrives (the scroll bar), and must never leave the title stuck.
		const wait = () => {
			clearTimeout(timer);
			timer = window.setTimeout(settle, SETTLE_AFTER_MS);
		};
		region.addEventListener("scroll", wait, { passive: true });
		return () => {
			clearTimeout(timer);
			region.removeEventListener("scroll", wait);
		};
	}, [headerRef, block, visit]);
};

/** The find row's parts, as `useFindRowCrowded` finds them. */
const CROWD_PARTS = {
	filter: styles.filter ?? "",
	chips: styles.chips ?? "",
	controls: styles.controls ?? "",
};

interface FindRowProps
	extends Omit<PageHeaderProps, "subtitle" | "quiet" | "trail"> {
	placeholder: string;
}

/** The find field, the filters on, the quick filters, then Sort. */
const FindRow = ({
	placeholder,
	filter,
	chips,
	controls,
	shownAsChips,
}: FindRowProps) => {
	const { search } = useFrameSlots();
	const routeFilters = (search?.filters ?? []).filter(
		(on) =>
			!(shownAsChips ?? []).some(
				(chip) => on.scope === chip.scope && on.text === chip.text,
			),
	);
	const [row, setRow] = useState<HTMLDivElement | null>(null);
	const crowded = useFindRowCrowded(row, CROWD_PARTS);
	return (
		<div
			ref={setRow}
			className={styles.findRow}
			data-crowded={crowded || undefined}
		>
			{search !== null && (
				<LibrarySearch
					search={search}
					placeholder={placeholder}
					className={styles.find}
				/>
			)}
			{filter !== undefined && <div className={styles.filter}>{filter}</div>}
			{(chips !== undefined || routeFilters.length > 0) && (
				<div className={styles.chips}>
					{chips}
					{routeFilters.map((on) => (
						<Chip
							key={on.key}
							label={on.text}
							accessibleLabel={on.label}
							pressed
							onToggle={on.onRemove}
						/>
					))}
				</div>
			)}
			{controls !== undefined && (
				<div className={styles.controls}>{controls}</div>
			)}
		</div>
	);
};
