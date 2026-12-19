import { useRouterState } from "@tanstack/react-router";
import {
	Children,
	cloneElement,
	isValidElement,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { FilterChip } from "@/components/molecules/FilterChip";
import { SourceChip } from "@/components/molecules/SourceChip";
import {
	HEADER_STATE,
	useHeaderCollapse,
	useToolbarLift,
} from "@/lib/hooks/use-header-collapse";
import { useChipFold } from "@/lib/hooks/use-chip-fold";
import { useChipOrder } from "@/lib/hooks/use-chip-order";
import { useFindRowLayout } from "@/lib/hooks/use-find-row-crowded";
import {
	SCROLL_PROGRESS,
	useScrollStyle,
} from "@/lib/hooks/use-scroll-progress";
import {
	ownRegion,
	SETTLE_AFTER_MS,
	TITLE_FOLD,
	TITLE_HEIGHT,
	TITLE_ROOM,
	TITLE_SLACK,
	titleFold,
	toolbarTitleProgress,
} from "@/lib/page-header-scroll";
import { foldRoom, settledScroll } from "@/lib/scroll-progress";
import type { TitleEdit } from "@/lib/title-edit";
import { useFrameSlots } from "./FrameContext";
import {
	type ChipBarSlot,
	ChipBarView,
	FindRowView,
	PageHeaderView,
	type Crumb,
} from "./PageHeaderView";
import { usePageHeading } from "./usePageHeading";

export type { Crumb } from "./PageHeaderView";
export type { TitleEdit } from "@/lib/title-edit";

export interface PageHeaderProps {
	/** Where the page sits, in place of its section: Authors › Cixin Liu. */
	trail?: Crumb[];
	/** A line under the name, such as who wrote a series. */
	subtitle?: ReactNode;
	/** Filter, after the find field. */
	filter?: ReactNode;
	/** The filters on, as sentences, then the quick filters. */
	chips?: ReactNode;
	/** Beside Filter: Clear and Save, or a shelf's Revert and Done. */
	chipActions?: ReactNode;
	/** At the end of the find row: Sort and View. */
	controls?: ReactNode;
	/** Keep the chips' given order, for grouped expressions. */
	preserveChipOrder?: boolean;
	/** A chip key pinned in view, such as the group being edited. */
	pinnedChip?: string;
	/** Beside the page's large title, e.g. a shelf's "…" menu. */
	titleAccessory?: ReactNode;
	/** The page is about its subject (an author): the find row steps back. */
	quiet?: boolean;
	/** The title renames in place: a shelf's (Rename, or a double-click). */
	titleEdit?: TitleEdit;
}

/**
 * The page's name, where it sits, and its find row: the find field, the
 * filters, and Sort. The name is set large in the serif with where it sits
 * above it, on both platforms; on the Mac it folds into the toolbar on
 * scroll. Only the controls take each platform's shape.
 */
export const PageHeader = ({
	trail,
	subtitle,
	filter,
	chips,
	chipActions,
	controls,
	titleAccessory,
	preserveChipOrder,
	pinnedChip,
	quiet = false,
	titleEdit,
}: PageHeaderProps) => {
	// Every page, All Books and a shelf included, has its large title.
	const { title, parent } = usePageHeading();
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
			);
			return {
				[SCROLL_PROGRESS]: progress.toFixed(3),
				// WebKit can leave a faded title painted under the toolbar's
				// blur after its opacity reaches 0; hidden, nothing is painted.
				visibility: progress === 0 ? "hidden" : "visible",
			};
		},
		href,
	);
	useTitleSettle(headerRef, block, href);
	return (
		<PageHeaderView
			title={title}
			crumbs={crumbs}
			quiet={quiet}
			folded={folded}
			toolbarTitle={toolbarTitle}
			titleAccessory={titleAccessory}
			subtitle={subtitle}
			titleEdit={titleEdit}
			setHeader={setHeader}
			setBlock={setBlock}
			setCompactTitle={setCompactTitle}
		>
			<FindRow
				placeholder="Find…"
				filter={filter}
				chips={chips}
				chipActions={chipActions}
				controls={controls}
				preserveChipOrder={preserveChipOrder}
				pinnedChip={pinnedChip}
			/>
		</PageHeaderView>
	);
};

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

interface FindRowProps
	extends Omit<
		PageHeaderProps,
		"subtitle" | "quiet" | "trail" | "titleAccessory" | "titleEdit"
	> {
	placeholder: string;
}

/**
 * The find field, Filter with Clear and the filter-bar actions, the chip
 * bar, then Sort and View. Laid out as one row or two clean rows whose
 * edges line up with the grid below.
 */
const FindRow = ({
	placeholder,
	filter,
	chips,
	chipActions,
	controls,
	preserveChipOrder = false,
	pinnedChip,
}: FindRowProps) => {
	const { search } = useFrameSlots();
	const [row, setRow] = useState<HTMLDivElement | null>(null);
	const layout = useFindRowLayout(row);
	const chipBar =
		chips !== undefined ? (
			<ChipBar
				chips={chips}
				preserveOrder={preserveChipOrder}
				pinnedChip={pinnedChip}
			/>
		) : null;
	return (
		<FindRowView
			rowRef={setRow}
			layout={layout}
			placeholder={placeholder}
			search={search}
			filter={filter}
			chipActions={chipActions}
			chipBar={chipBar}
			controls={controls}
		/>
	);
};

const useChipSlots = (chips: ReactNode, preserveOrder: boolean) => {
	const slots: ReactNode[] = [];
	Children.forEach(chips, (slot) => {
		if (slot === null || slot === undefined || typeof slot === "boolean")
			return;
		slots.push(slot);
	});
	const rawKeys = slots.map((slot, index) =>
		isValidElement(slot) && slot.key !== null ? String(slot.key) : `${index}`,
	);
	const order = useChipOrder(rawKeys);
	const keys = preserveOrder ? rawKeys : order.keys;
	const items = slots.flatMap((slot, index) => {
		const key = rawKeys[index];
		return key === undefined ? [] : [{ key, slot }];
	});
	const byKey = new Map(items.map((item) => [item.key, item.slot]));
	return {
		newest: preserveOrder ? null : order.newest,
		keys,
		items: keys.flatMap((key) => {
			const slot = byKey.get(key);
			return slot === undefined ? [] : [{ key, slot }];
		}),
	};
};

// Folded chips are rows of one list, × at each row's end, whatever kind.
const popoverSlot = (slot: ReactNode) =>
	isValidElement<{ row?: boolean }>(slot) &&
	(slot.type === FilterChip || slot.type === SourceChip)
		? cloneElement(slot, { row: true })
		: slot;

/**
 * The chips on the find row or a line of their own. What doesn't fit
 * folds behind "N more", which opens a popover of the folded chips.
 */
export const ChipBar = ({
	chips,
	preserveOrder = false,
	pinnedChip,
}: {
	chips: ReactNode;
	preserveOrder?: boolean;
	pinnedChip?: string;
}) => {
	const { newest, keys, items } = useChipSlots(chips, preserveOrder);
	const [list, setList] = useState<HTMLDivElement | null>(null);
	const [open, setOpen] = useState(false);
	const fold = useChipFold({ list, keys, pinnedChip });
	useEffect(() => {
		if (!open || fold.overflows) return;
		const timer = setTimeout(() => setOpen(false), 120);
		return () => clearTimeout(timer);
	}, [open, fold.overflows]);
	const slots: ChipBarSlot[] = items.map((item) => ({
		key: item.key,
		slot: item.slot,
		popoverSlot: popoverSlot(item.slot),
	}));
	const idle = !fold.overflows;
	const foldedSlots = idle
		? []
		: slots.filter((_, index) => fold.isFolded(index));
	return (
		<ChipBarView
			slots={slots}
			keysCount={keys.length}
			visible={fold.visible}
			foldedSlots={foldedSlots}
			newest={newest}
			overflows={fold.overflows}
			foldedCount={fold.foldedCount}
			open={open}
			onOpenChange={setOpen}
			listRef={setList}
		/>
	);
};
