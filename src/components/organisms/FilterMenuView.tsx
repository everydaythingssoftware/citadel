import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import {
	type ButtonHTMLAttributes,
	forwardRef,
	Fragment,
	isValidElement,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
} from "react";
import { CloseGlyph } from "@/components/icons/CloseGlyph";
import { FluentFilter } from "@/components/icons/FluentGlyphs";
import { ValuePicker } from "@/components/molecules/ValuePicker";
import {
	ignorePopoverInteractOutside,
	OverlayPortalContext,
} from "@/components/ui/popover-interop";
import { addsMore, type FilterMenuRow } from "@/lib/filter-menu";
import type { ValuePickerModel } from "@/lib/hooks/use-value-picker";
import styles from "./FilterMenu.module.css";

/**
 * Filter, tinted and counting once filters apply, so the page says it is
 * filtered even with the chips folded away (or, on a phone, in the sheet).
 */
export const FilterButton = forwardRef<
	HTMLButtonElement,
	{
		count: number;
	} & ButtonHTMLAttributes<HTMLButtonElement>
>(({ count, ...props }, ref) => (
	<button
		ref={ref}
		type="button"
		className={styles.button}
		data-active={count > 0 || undefined}
		aria-haspopup="dialog"
		aria-keyshortcuts="F"
		aria-label={count > 0 ? `Filter, ${count} applied` : undefined}
		{...props}
	>
		<span className={styles.glyph} aria-hidden="true">
			<FluentFilter />
		</span>
		Filter
		{count > 0 && (
			<span className={styles.count} aria-hidden="true">
				{count}
			</span>
		)}
	</button>
));
FilterButton.displayName = "FilterButton";

export interface FilterMenuSheetFrameProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	count: number;
	/** On a phone with filters on: × joins Filter as one split pill. */
	onClear?: () => void;
	/** A saved shelf out of edit mode: a quiet row to Edit Shelf. */
	onEditRules?: () => void;
	sheet: HTMLDivElement | null;
	setSheet: (element: HTMLDivElement | null) => void;
	children: ReactNode;
}

/** The phone's Filter sheet shell: trigger, bottom sheet, and footer. */
export const FilterMenuSheetFrame = ({
	open,
	onOpenChange,
	count,
	onClear,
	onEditRules,
	sheet,
	setSheet,
	children,
}: FilterMenuSheetFrameProps) => (
	<Dialog.Root open={open} onOpenChange={onOpenChange}>
		{onClear === undefined ? (
			<Dialog.Trigger asChild>
				<FilterButton count={count} />
			</Dialog.Trigger>
		) : (
			<div className={styles.splitPill}>
				<Dialog.Trigger asChild>
					<FilterButton count={count} />
				</Dialog.Trigger>
				<span className={styles.splitDivider} aria-hidden="true" />
				<button
					type="button"
					className={styles.splitClear}
					aria-label="Clear filters"
					onClick={onClear}
				>
					<CloseGlyph width={12} height={12} strokeWidth={1.6} />
				</button>
			</div>
		)}
		<Dialog.Portal>
			<Dialog.Overlay className={styles.scrim} />
			<Dialog.Content
				ref={setSheet}
				className={styles.sheet}
				aria-describedby={undefined}
				onInteractOutside={ignorePopoverInteractOutside}
				// Opens on what applies, with no keyboard over it: the find
				// field waits for a tap.
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					(event.currentTarget as HTMLElement | null)?.focus();
				}}
			>
				<OverlayPortalContext.Provider value={sheet}>
					<span className={styles.grabber} aria-hidden="true" />
					<Dialog.Title className={styles.hidden}>Filter</Dialog.Title>
					<div className={styles.sheetBody}>{children}</div>
					<div className={styles.sheetFooter}>
						{onEditRules !== undefined && (
							<button
								type="button"
								className={styles.editRules}
								onClick={onEditRules}
							>
								Edit shelf rules…
							</button>
						)}
						<Dialog.Close asChild>
							<button type="button" className={styles.done}>
								Done
							</button>
						</Dialog.Close>
					</div>
				</OverlayPortalContext.Provider>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
);

export interface FilterMenuPopoverFrameProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	count: number;
	anchorRef: RefObject<HTMLElement | null>;
	hasAnchor: boolean;
	children: ReactNode;
}

/** The desktop Filter popover shell: trigger, optional group anchor, content. */
export const FilterMenuPopoverFrame = ({
	open,
	onOpenChange,
	count,
	anchorRef,
	hasAnchor,
	children,
}: FilterMenuPopoverFrameProps) => (
	<Popover.Root open={open} onOpenChange={onOpenChange}>
		<Popover.Trigger asChild>
			<FilterButton count={count} />
		</Popover.Trigger>
		{hasAnchor && (
			<Popover.Anchor virtualRef={anchorRef as RefObject<HTMLElement>} />
		)}
		<Popover.Portal>
			<Popover.Content
				className={styles.popover}
				data-narrow
				side="bottom"
				align="start"
				sideOffset={8}
				collisionPadding={12}
				aria-label="Filter"
			>
				{children}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
);

export interface FilterMenuRowsViewProps {
	query: string;
	onQueryChange: (query: string) => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
	listId: string;
	rowId: (index: number) => string;
	rows: FilterMenuRow[];
	highlighted: number;
	onHighlight: (index: number) => void;
	onChoose: (row: FilterMenuRow, more: boolean) => void;
	onClearGroup: () => void;
	menuGroup: number | null;
	/** Shown under the find field until something is typed. */
	applied?: ReactNode;
	/** The phone's sheet: group targeting is named in the list's head. */
	phone: boolean;
	/** Puts the caret in the menu's search when it opens. */
	autoFocus: boolean;
	isMac: boolean;
	/** A saved shelf out of edit mode: a quiet row to Edit Shelf. */
	onEditRules?: () => void;
}

/** The filter menu's search field, rows and footer: data and callbacks in. */
export const FilterMenuRowsView = ({
	query,
	onQueryChange,
	onKeyDown,
	listId,
	rowId,
	rows,
	highlighted,
	onHighlight,
	onChoose,
	onClearGroup,
	menuGroup,
	applied,
	phone,
	autoFocus,
	isMac,
	onEditRules,
}: FilterMenuRowsViewProps) => {
	const sections = applied !== undefined && query === "";
	const groupTarget = phone && menuGroup !== null;
	return (
		<div className={styles.menu}>
			<input
				className={styles.search}
				type="search"
				// biome-ignore lint/a11y/noAutofocus: the menu opens for typing, as Linear's does; a phone's sheet opens on what applies, without its keyboard.
				autoFocus={autoFocus}
				placeholder={
					menuGroup !== null
						? "Add filter to group…"
						: applied === undefined
							? "Filter by…"
							: "Find a filter…"
				}
				aria-label="Filter by"
				role="combobox"
				aria-expanded
				aria-controls={listId}
				aria-autocomplete="list"
				aria-activedescendant={rows.length > 0 ? rowId(highlighted) : undefined}
				value={query}
				onChange={(event) => onQueryChange(event.currentTarget.value)}
				onKeyDown={onKeyDown}
			/>
			{sections && applied}
			{sections && (
				<div className={styles.listHead}>
					<h3 className={styles.sectionTitle}>
						{groupTarget ? "Add to filter group" : "All filters"}
					</h3>
					{groupTarget && (
						<button
							type="button"
							className={styles.clearGroup}
							onClick={onClearGroup}
						>
							Done
						</button>
					)}
				</div>
			)}
			<div
				id={listId}
				role="listbox"
				aria-label="Filters"
				className={styles.rows}
				data-sections={sections || undefined}
			>
				{rows.map((row, index) => (
					<Fragment key={row.key}>
						{row.kind === "group" && index > 0 && (
							<hr className={styles.menuDivider} />
						)}
						{/* biome-ignore lint/a11y/useKeyWithClickEvents: the field above takes the keys (aria-activedescendant). */}
						<div
							id={rowId(index)}
							role="option"
							aria-selected={index === highlighted}
							aria-checked={row.kind === "value" ? row.on : undefined}
							aria-label={
								row.kind === "field"
									? `${row.label}, choose values`
									: row.kind === "group" || row.kind === "source"
										? row.label
										: `${row.fieldLabel} is ${row.label}`
							}
							tabIndex={-1}
							className={styles.menuRow}
							data-group-row={row.kind === "group" || undefined}
							data-highlighted={
								(index === highlighted && !sections) || undefined
							}
							onMouseDown={(event) => event.preventDefault()}
							onMouseMove={() => {
								if (highlighted !== index) onHighlight(index);
							}}
							onClick={(event) => onChoose(row, addsMore(event, isMac))}
						>
							{row.kind === "field" ? (
								<>
									<span className={styles.rowLabel}>{row.label}</span>
									<span className={styles.path} aria-hidden="true">
										›
									</span>
								</>
							) : row.kind === "group" ? (
								<span className={styles.groupRowText}>
									<span className={styles.rowLabel}>{row.label}</span>
									{row.description !== undefined && (
										<span className={styles.rowDescription}>
											{row.description}
										</span>
									)}
								</span>
							) : row.kind === "source" ? (
								<span className={styles.rowLabel}>{row.label}</span>
							) : (
								<>
									<span className={styles.rowLabel}>
										<span className={styles.path}>{row.fieldLabel} › </span>
										{row.label}
									</span>
									{row.on && <RowTick />}
								</>
							)}
						</div>
					</Fragment>
				))}
				{rows.length === 0 && (
					<div className={styles.empty}>No filters match</div>
				)}
			</div>
			{onEditRules !== undefined && (
				<div className={styles.menuFooter}>
					<button
						type="button"
						className={styles.editRules}
						onClick={onEditRules}
					>
						Edit shelf rules…
					</button>
				</div>
			)}
		</div>
	);
};

export interface FieldPickerViewProps {
	picker: ValuePickerModel;
	/** Back to every field in the Filter menu. */
	onBack: () => void;
}

/** A field's value picker with a way back to the menu's fields. */
export const FieldPickerView = ({ picker, onBack }: FieldPickerViewProps) => (
	<ValuePicker
		picker={picker}
		header={
			<button type="button" className={styles.back} onClick={onBack}>
				<BackChevron />
				Filter
			</button>
		}
	/>
);

export type AppliedSectionRowKind = "join" | "chip" | "group";

export interface AppliedSectionRow {
	key: string;
	kind: AppliedSectionRowKind;
	content: ReactNode;
}

export interface FilterAppliedSectionViewProps {
	title: string;
	phone: boolean;
	grouped: boolean;
	rows: readonly AppliedSectionRow[];
	extra: readonly ReactNode[];
}

const SectionHead = ({ title }: { title: string }) => (
	<div className={styles.sectionHead}>
		<h3 className={styles.sectionTitle}>{title}</h3>
	</div>
);

const ExtraList = ({ extra }: { extra: readonly ReactNode[] }) => {
	if (extra.length === 0) return null;
	const nodes = extra.map((node, index) => (
		<Fragment
			key={isValidElement(node) && node.key !== null ? node.key : index}
		>
			{node}
		</Fragment>
	));
	return <div className={styles.extraList}>{nodes}</div>;
};

/**
 * The phone's applied filters, laid out as Linear's sheet lists them: flat
 * filters in a list, or grouped expressions as trays with joining words.
 */
export const FilterAppliedSectionView = ({
	title,
	phone,
	grouped,
	rows,
	extra,
}: FilterAppliedSectionViewProps) => {
	if (!grouped)
		return (
			<section
				className={styles.section}
				data-phone={phone || undefined}
				aria-label={title}
			>
				<SectionHead title={title} />
				{rows.length > 0 && (
					<ul className={styles.appliedList}>
						{rows.map((row) => (
							<li key={row.key} className={styles.appliedRow}>
								{row.content}
							</li>
						))}
					</ul>
				)}
				<ExtraList extra={extra} />
			</section>
		);
	return (
		<section
			className={styles.section}
			data-phone={phone || undefined}
			aria-label={title}
		>
			<SectionHead title={title} />
			<div className={styles.appliedGroups}>
				{rows.map((row) =>
					row.kind === "join" ? (
						<div key={row.key} className={styles.appliedJoinRow}>
							{row.content}
						</div>
					) : row.kind === "group" ? (
						<Fragment key={row.key}>{row.content}</Fragment>
					) : (
						<div
							key={row.key}
							className={styles.appliedGroupRow}
							data-phone={phone || undefined}
						>
							{row.content}
						</div>
					),
				)}
				<ExtraList extra={extra} />
			</div>
		</section>
	);
};

/** A value added with ⌘ while the menu stays open. */
const RowTick = () => (
	<svg
		className={styles.rowTick}
		width="12"
		height="12"
		viewBox="0 0 10 10"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="M1.8 5.2L4 7.4L8.2 2.6"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const BackChevron = () => (
	<svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
		<path
			d="M6.5 1.5 3 5l3.5 3.5"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
