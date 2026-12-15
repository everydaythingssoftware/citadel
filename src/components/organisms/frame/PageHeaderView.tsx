import * as Popover from "@radix-ui/react-popover";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { moreLabel } from "@/lib/chip-fold";
import { FIND_ROW_LAYOUT, type FindRowLayout } from "@/lib/find-row";
import type { LibrarySearchModel } from "@/lib/hooks/use-library-search";
import type { TitleEdit } from "@/lib/title-edit";
import { LibrarySearch } from "./LibrarySearch";
import styles from "./PageHeader.module.css";

/** A step in the trail above the page's name, e.g. Authors, then an author. */
export interface Crumb {
	label: string;
	to: string;
	search?: Record<string, string | number | (string | number)[]>;
}

export interface PageHeaderViewProps {
	title: string;
	crumbs: Crumb[];
	/** The page is about its subject (an author): the find row steps back. */
	quiet?: boolean;
	folded: boolean;
	/** Where a page's compact title goes in the Mac's toolbar. */
	toolbarTitle: HTMLElement | null;
	titleAccessory?: ReactNode;
	subtitle?: ReactNode;
	titleEdit?: TitleEdit;
	setHeader: (element: HTMLElement | null) => void;
	setBlock: (element: HTMLDivElement | null) => void;
	setCompactTitle: (element: HTMLElement | null) => void;
	/** The find row beneath the title. */
	children: ReactNode;
}

/**
 * The page's name, where it sits, and its find row: pure visual shell for
 * the wiring that measures the scroll fold and heading.
 */
export const PageHeaderView = ({
	title,
	crumbs,
	quiet = false,
	folded,
	toolbarTitle,
	titleAccessory,
	subtitle,
	titleEdit,
	setHeader,
	setBlock,
	setCompactTitle,
	children,
}: PageHeaderViewProps) => (
	<header
		ref={setHeader}
		className={styles.mac}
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
		{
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
					<div className={styles.titleRow}>
						{titleEdit?.editing ? (
							<TitleField title={title} edit={titleEdit} />
						) : (
							<h1 className={styles.macTitle} onDoubleClick={titleEdit?.start}>
								{title}
							</h1>
						)}
						{titleAccessory !== undefined && (
							<div className={styles.titleAccessory}>{titleAccessory}</div>
						)}
					</div>
					{subtitle !== undefined && (
						<div className={styles.subtitle}>{subtitle}</div>
					)}
				</div>
			</div>
		}
		{children}
	</header>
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

/**
 * The large title as a field, the same size and place, sized to what is
 * typed (the hidden copy beside it sets the width).
 */
const TitleField = ({ title, edit }: { title: string; edit: TitleEdit }) => (
	<h1 className={styles.macTitle} data-editing>
		<span className={styles.titleField}>
			<span className={styles.titleSizer} aria-hidden="true">
				{edit.draft || " "}
			</span>
			<input
				className={styles.titleInput}
				// The hidden copy sizes the field, not the input's default width.
				size={1}
				value={edit.draft}
				aria-label={`Name of ${title}`}
				aria-invalid={edit.error !== null || undefined}
				// biome-ignore lint/a11y/noAutofocus: Rename puts the caret in the name, as Finder does.
				autoFocus
				onFocus={(event) => event.currentTarget.select()}
				onChange={(event) => edit.change(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						edit.commit();
					} else if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						edit.cancel();
					}
				}}
				onBlur={edit.commit}
			/>
		</span>
		{edit.error !== null && (
			<span role="alert" className={styles.titleError}>
				{edit.error}
			</span>
		)}
	</h1>
);

export interface FindRowViewProps {
	rowRef?: (element: HTMLDivElement | null) => void;
	layout: FindRowLayout;
	placeholder: string;
	search: LibrarySearchModel | null;
	filter?: ReactNode;
	chipActions?: ReactNode;
	chipBar: ReactNode;
	controls?: ReactNode;
}

/**
 * The find field, Filter with Clear and the filter-bar actions, the chip
 * bar, then Sort and View. Laid out as one row or two clean rows whose
 * edges line up with the grid below.
 */
export const FindRowView = ({
	rowRef,
	layout,
	placeholder,
	search,
	filter,
	chipActions,
	chipBar,
	controls,
}: FindRowViewProps) => {
	const findField =
		search !== null ? (
			<LibrarySearch
				search={search}
				placeholder={placeholder}
				className={styles.find}
			/>
		) : null;
	const filterGroup =
		filter !== undefined || chipActions !== undefined ? (
			<div className={styles.filter} data-find-row-part="filter">
				{filter}
				{chipActions}
			</div>
		) : null;
	const hasChipBar =
		chipBar !== null && chipBar !== undefined && chipBar !== false;
	const controlGroup =
		controls !== undefined ? (
			<div className={styles.controls} data-find-row-part="controls">
				{controls}
			</div>
		) : null;
	return (
		<div ref={rowRef} className={styles.findRow} data-layout={layout}>
			{layout === FIND_ROW_LAYOUT.oneRow ? (
				<div className={styles.rowLine}>
					{findField}
					{filterGroup}
					{chipBar}
					{controlGroup}
				</div>
			) : layout === FIND_ROW_LAYOUT.chipsBelow ? (
				<>
					<div className={styles.rowLine}>
						{findField}
						{filterGroup}
						{controlGroup}
					</div>
					{hasChipBar && (
						<div className={`${styles.rowLine} ${styles.chipsRow}`}>
							{chipBar}
						</div>
					)}
				</>
			) : (
				<>
					<div className={styles.rowLine}>
						{findField}
						{filterGroup}
					</div>
					{(hasChipBar || controlGroup !== null) && (
						<div className={styles.rowLine}>
							{chipBar}
							{controlGroup}
						</div>
					)}
				</>
			)}
		</div>
	);
};

export interface ChipBarSlot {
	key: string;
	slot: ReactNode;
	/** The same chip rendered as a row inside the folded popover. */
	popoverSlot: ReactNode;
}

export interface ChipBarViewProps {
	slots: readonly ChipBarSlot[];
	keysCount: number;
	visible: readonly boolean[];
	foldedSlots: readonly ChipBarSlot[];
	newest: string | null;
	overflows: boolean;
	foldedCount: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	listRef?: (element: HTMLDivElement | null) => void;
}

/**
 * The chips on the find row or a line of their own. What doesn't fit
 * folds behind "N more", which opens a popover of the folded chips.
 */
export const ChipBarView = ({
	slots,
	keysCount,
	visible,
	foldedSlots,
	newest,
	overflows,
	foldedCount,
	open,
	onOpenChange,
	listRef,
}: ChipBarViewProps) => {
	if (slots.length === 0) return null;
	const idle = !overflows;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of applied filter chips, not a form's fieldset.
		<div role="group" aria-label="Applied filters" className={styles.chips}>
			<div ref={listRef} className={styles.chipList} data-chip-list>
				{slots.map((item, index) => {
					const folded = !(visible[index] ?? true);
					return (
						<span
							key={item.key}
							className={styles.chipSlot}
							data-chip-slot
							data-folded={folded || undefined}
							data-newest={!folded && item.key === newest ? true : undefined}
							aria-hidden={folded || undefined}
							inert={folded}
						>
							{item.slot}
						</span>
					);
				})}
				{slots.length > 1 && (
					<Popover.Root open={open} onOpenChange={onOpenChange}>
						<Popover.Trigger asChild>
							<button
								type="button"
								className={styles.chipMore}
								data-chip-more
								data-idle={idle || undefined}
								aria-hidden={idle || undefined}
								tabIndex={idle ? -1 : undefined}
								aria-haspopup="dialog"
								aria-expanded={idle ? undefined : open}
								aria-label={
									idle
										? undefined
										: `Show ${foldedCount} more ${foldedCount === 1 ? "filter" : "filters"}`
								}
								onClick={(event) => {
									if (idle) event.preventDefault();
								}}
							>
								{idle ? moreLabel(keysCount) : moreLabel(foldedCount)}
								<FoldChevron />
							</button>
						</Popover.Trigger>
						<Popover.Portal>
							<Popover.Content
								className={styles.chipPopover}
								side="bottom"
								align="start"
								sideOffset={6}
								collisionPadding={16}
								aria-label="More filters"
							>
								<ul className={styles.chipPopoverList}>
									{foldedSlots.map((item) => (
										<li key={item.key} className={styles.chipPopoverRow}>
											{item.popoverSlot}
										</li>
									))}
								</ul>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				)}
			</div>
		</div>
	);
};

const FoldChevron = () => (
	<svg
		width="10"
		height="10"
		viewBox="0 0 10 10"
		fill="none"
		aria-hidden="true"
		className={styles.chipMoreChevron}
	>
		<path
			d="M2 3.5 5 6.5l3-3"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
