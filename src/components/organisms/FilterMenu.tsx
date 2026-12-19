import { type ReactNode, useEffect, useRef, useState } from "react";
import { FilterChip } from "@/components/molecules/FilterChip";
import {
	FilterGroupTray,
	FilterJoinWord,
} from "@/components/molecules/FilterGroupTray";
import { type FilterField, POLARITY } from "@/lib/filter-conditions";
import { setMatch } from "@/lib/filter-expression";
import { filterPickPath } from "@/lib/filter-groups";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { useChipOrder } from "@/lib/hooks/use-chip-order";
import { useFilterMenu } from "@/lib/hooks/use-filter-menu";
import { useValuePicker } from "@/lib/hooks/use-value-picker";
import { usePlatform } from "@/lib/platform";
import { sourceActionLabel } from "@/lib/shelf-sources";
import {
	FilterSourcePicker,
	type FilterSourceMenuModel,
} from "./FilterSourcePicker";
import {
	type AppliedSectionRow,
	FieldPickerView,
	FilterAppliedSectionView,
	FilterMenuPopoverFrame,
	FilterMenuRowsView,
	FilterMenuSheetFrame,
} from "./FilterMenuView";

interface FilterMenuProps {
	filters: BookFilters;
	/**
	 * Temporary filters applied: Filter reads as on, with their count. A
	 * shelf's own rules, while it is edited, don't count.
	 */
	count: number;
	/** A phone: a sheet from the bottom, with the chips that are on. */
	phone: boolean;
	/**
	 * The phone's sheet lists what applies above every field to add: the
	 * filters (or, editing a shelf, its rules) and the shelf's book chips.
	 * Clear and Save… live beside Filter.
	 */
	applied?: AppliedSection;
	/** On a phone with filters on: × joins Filter as one split pill. */
	onClear?: () => void;
	/** On a saved shelf out of edit mode: opens Edit Shelf. */
	onEditRules?: () => void;
	/** In Edit Shelf: Add source… or Connect Hardcover… at the menu's end. */
	sourceMenu?: FilterSourceMenuModel;
}

export interface AppliedSection {
	/** "Applied filters", or "Shelf rules" while a shelf is edited. */
	title: string;
	/** Rows after the filters', such as a shelf's book chips. */
	extra?: ReactNode[];
}

/**
 * Filter: one button with every filter inside. Typing finds fields and
 * values together ("Tag › Fantasy"); a value chosen becomes a chip at
 * once, and a field opens its values to tick. On a phone it is a sheet,
 * with the chips that are on above the menu.
 */
export const FilterMenu = ({
	filters,
	count,
	phone,
	applied,
	onClear,
	onEditRules,
	sourceMenu,
}: FilterMenuProps) => {
	const setOpen = filters.setMenuOpen;
	const close = () => setOpen(false);
	const editRules =
		onEditRules === undefined
			? undefined
			: () => {
					if (!phone) close();
					onEditRules();
				};
	const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
	const virtualAnchorRef = useRef<HTMLElement>(null);
	virtualAnchorRef.current = filters.menuAnchor;
	if (phone)
		return (
			<FilterMenuSheetFrame
				open={
					filters.menuOpen ||
					(filters.menuGroup !== null && filters.menuAnchor === null)
				}
				onOpenChange={setOpen}
				count={count}
				onClear={onClear}
				onEditRules={editRules}
				sheet={sheet}
				setSheet={setSheet}
			>
				<FilterMenuBody
					filters={filters}
					close={close}
					applied={
						<AppliedList
							filters={filters}
							applied={applied ?? { title: "Applied filters" }}
							phone
						/>
					}
					phone
					autoFocus={false}
					sourceMenu={sourceMenu}
				/>
			</FilterMenuSheetFrame>
		);
	return (
		<FilterMenuPopoverFrame
			open={filters.menuOpen}
			onOpenChange={setOpen}
			count={count}
			anchorRef={virtualAnchorRef}
			hasAnchor={filters.menuAnchor !== null}
		>
			<FilterMenuBody
				filters={filters}
				close={close}
				onEditRules={editRules}
				sourceMenu={sourceMenu}
				autoFocus
			/>
		</FilterMenuPopoverFrame>
	);
};

/** The menu itself, mounted as it opens: a fresh search every time. */
export const FilterMenuBody = ({
	filters,
	close,
	initialField = null,
	applied,
	phone = false,
	autoFocus = applied === undefined,
	onEditRules,
	sourceMenu,
}: {
	filters: BookFilters;
	close: () => void;
	initialField?: FilterField | null;
	/** Shown under the find field until something is typed. */
	applied?: ReactNode;
	/** The phone's sheet: group targeting is named in the list's head. */
	phone?: boolean;
	/** Puts the caret in the menu's search when it opens. */
	autoFocus?: boolean;
	/** A saved shelf out of edit mode: a quiet row to Edit Shelf. */
	onEditRules?: () => void;
	sourceMenu?: FilterSourceMenuModel;
}) => {
	const [sourceOpen, setSourceOpen] = useState(
		() => sourceMenu?.startInPicker === true && sourceMenu.hasKey,
	);
	const onMenuOpened = sourceMenu?.onMenuOpened;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as the menu mounts.
	useEffect(() => {
		onMenuOpened?.();
	}, []);
	const menu = useFilterMenu(
		filters,
		close,
		initialField,
		sourceMenu === undefined
			? undefined
			: {
					label: sourceActionLabel(sourceMenu.hasKey),
					hasKey: sourceMenu.hasKey,
					onChoose: () => {
						if (!sourceMenu.hasKey) {
							close();
							sourceMenu.onConnect();
							return;
						}
						setSourceOpen(true);
					},
				},
	);
	const isMac = usePlatform().os === "macos";
	if (sourceOpen && sourceMenu !== undefined)
		return (
			<FilterSourcePicker
				menu={sourceMenu}
				onBack={() => setSourceOpen(false)}
				onClose={close}
			/>
		);
	return menu.field === null ? (
		<FilterMenuRowsView
			query={menu.query}
			onQueryChange={menu.setQuery}
			onKeyDown={menu.onKeyDown}
			listId={menu.listId}
			rowId={menu.rowId}
			rows={menu.rows}
			highlighted={menu.highlighted}
			onHighlight={menu.setHighlighted}
			onChoose={menu.choose}
			onClearGroup={() => filters.setMenuGroup(null)}
			menuGroup={filters.menuGroup}
			applied={applied}
			phone={phone}
			autoFocus={autoFocus}
			isMac={isMac}
			onEditRules={onEditRules}
		/>
	) : (
		<FieldPicker
			key={menu.field}
			filters={filters}
			field={menu.field}
			onBack={menu.back}
		/>
	);
};

const FieldPicker = ({
	filters,
	field,
	onBack,
}: {
	filters: BookFilters;
	field: FilterField;
	onBack: () => void;
}) => {
	const at = filterPickPath(filters.expression, filters.menuGroup);
	const picker = useValuePicker(
		filters,
		field,
		POLARITY.include,
		undefined,
		at,
	);
	return <FieldPickerView picker={picker} onBack={onBack} />;
};

const isShownNode = (node: ReactNode): boolean =>
	node !== null &&
	node !== undefined &&
	typeof node !== "boolean" &&
	node !== "";

/**
 * The phone's applied filters, one row each as Linear's sheet lists them:
 * the field, then the operator and value, each a button as on a chip, and
 * × at the end.
 */
const AppliedList = ({
	filters,
	applied,
	phone,
}: {
	filters: BookFilters;
	applied: AppliedSection;
	phone: boolean;
}) => {
	const chipOrder = useChipOrder(filters.chips.map((chip) => chip.key));
	const byKey = new Map(filters.chips.map((chip) => [chip.key, chip]));
	const chips = chipOrder.keys.flatMap((key) => {
		const chip = byKey.get(key);
		return chip === undefined ? [] : [chip];
	});
	const extra = (applied.extra ?? []).filter(isShownNode);
	if (chips.length === 0 && extra.length === 0 && !filters.grouped) return null;
	if (!filters.grouped)
		return (
			<FilterAppliedSectionView
				title={applied.title}
				phone={phone}
				grouped={false}
				rows={chips.map((chip) => ({
					key: chip.key,
					kind: "chip",
					content: (
						<FilterChip chip={chip} filters={filters} phone={phone} row />
					),
				}))}
				extra={extra}
			/>
		);
	const rows = filters.expressionView.items.flatMap(
		(entry, index): AppliedSectionRow[] => {
			const key =
				entry.kind === "condition" ? entry.chip.key : `group:${entry.item}`;
			const join: AppliedSectionRow[] =
				filters.match === "any" && index > 0
					? [
							{
								key: `join:${key}`,
								kind: "join",
								content: (
									<FilterJoinWord
										match={filters.match}
										onChange={(match) =>
											filters.applyExpression(
												setMatch(filters.expression, match),
											)
										}
									/>
								),
							},
						]
					: [];
			if (entry.kind === "condition")
				return [
					...join,
					{
						key,
						kind: "chip",
						content: (
							<FilterChip
								chip={entry.chip}
								filters={filters}
								phone={phone}
								row
							/>
						),
					},
				];
			return [
				...join,
				{
					key,
					kind: "group",
					content: (
						<FilterGroupTray
							filters={filters}
							group={entry.group}
							groupItem={entry.item}
							chips={entry.chips}
							card
						/>
					),
				},
			];
		},
	);
	return (
		<FilterAppliedSectionView
			title={applied.title}
			phone={phone}
			grouped
			rows={rows}
			extra={extra}
		/>
	);
};
