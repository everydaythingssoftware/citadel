import type { ReactNode } from "react";
import type { FacetAuthor } from "@/bindings";
import { ClearFilters } from "@/components/molecules/FilterBarActionsView";
import { filterExpressionNodes } from "@/components/molecules/FilterExpressionItems";
import { SeriesByline } from "@/components/molecules/SeriesByline";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { SortGlyph } from "@/components/icons/SortGlyph";
import { GridViewGlyph, ListViewGlyph } from "@/components/icons/ViewGlyphs";
import { FilterMenu } from "@/components/organisms/FilterMenu";
import type { FilterSourceMenuModel } from "@/components/organisms/FilterSourcePicker";
import { PageHeader } from "@/components/organisms/frame/PageHeader";
import {
	PullDownButton,
	SegmentedControl,
	type SegmentedControlItem,
} from "@/components/ui";
import { filterBadgeCount } from "@/lib/books-page-menus";
import type { ContextMenuEntry } from "@/lib/context-menu";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import type { ShelfRenameActions } from "@/lib/hooks/use-shelf-actions";
import { placePath } from "@/lib/navigation/place-routes";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
} from "@/lib/platform/settings/types";
import { type SeriesOrder, sortButtonValue } from "@/lib/sort-menu";
import { shelfTitleEdit } from "@/lib/title-edit";
import type { LibraryBookView } from "@/stores/library-view/store";
import styles from "./BooksHeader.module.css";

const VIEW_OPTIONS: readonly SegmentedControlItem<LibraryBookView>[] = [
	{
		value: "grid",
		label: <GridViewGlyph />,
		"aria-label": "Grid view",
	},
	{
		value: "list",
		label: <ListViewGlyph />,
		"aria-label": "List view",
	},
];

export interface BooksHeaderProps {
	quiet: boolean;
	soleAuthor?: FacetAuthor;
	seriesAuthors: FacetAuthor[];
	shelf: SmartShelf | null;
	shelfMenu: () => ContextMenuEntry[];
	rename: ShelfRenameActions;
	filters: BookFilters;
	phone: boolean;
	shelfActions: boolean;
	pageLeftOut: boolean;
	clearShown: boolean;
	extraChips: ReactNode[] | null;
	onClearFilters: () => void;
	onEditRules: () => void;
	sourceMenu?: FilterSourceMenuModel;
	barActions: ReactNode;
	view: LibraryBookView;
	onViewChange: (view: LibraryBookView) => void;
	sortOrder: LibraryBookSortOrderKey;
	seriesOrder: SeriesOrder;
	sortMenu: () => ContextMenuEntry[];
	viewMenu: () => ContextMenuEntry[];
	touchSelection: boolean;
	selectingBooks: boolean;
	onExitSelectMode: () => void;
	onEnterSelectMode: () => void;
}

/** The books page's header: title, trail and shelf actions, filter bar, and view controls. */
export const BooksHeader = ({
	quiet,
	soleAuthor,
	seriesAuthors,
	shelf,
	shelfMenu,
	rename,
	filters,
	phone,
	shelfActions,
	pageLeftOut,
	clearShown,
	extraChips,
	onClearFilters,
	onEditRules,
	sourceMenu,
	barActions,
	view,
	onViewChange,
	sortOrder,
	seriesOrder,
	sortMenu,
	viewMenu,
	touchSelection,
	selectingBooks,
	onExitSelectMode,
	onEnterSelectMode,
}: BooksHeaderProps) => {
	const titleEdit = shelfTitleEdit(shelf, rename);
	return (
		<PageHeader
			quiet={quiet}
			trail={
				soleAuthor === undefined
					? undefined
					: [
							{ label: "Authors", to: "/authors" },
							{
								label: soleAuthor.name,
								to: placePath({ kind: "author", id: soleAuthor.id }),
							},
						]
			}
			subtitle={
				seriesAuthors.length > 1 ? (
					<SeriesByline authors={seriesAuthors} />
				) : undefined
			}
			titleAccessory={
				shelf === null ? undefined : (
					<PullDownButton
						bare
						chevron={false}
						label={<F7Ellipsis aria-hidden="true" width={16} height={16} />}
						accessibleLabel="Shelf actions"
						tooltip="Shelf actions"
						menuLabel="Shelf actions"
						className={styles.shelfMenu}
						items={shelfMenu}
					/>
				)
			}
			titleEdit={titleEdit}
			filter={
				<>
					<FilterMenu
						filters={filters}
						count={filterBadgeCount(
							filters.chips.length,
							shelfActions,
							pageLeftOut,
						)}
						phone={phone}
						applied={{
							title: shelfActions ? "Shelf rules" : "Applied filters",
							extra: extraChips || [],
						}}
						onClear={phone && clearShown ? onClearFilters : undefined}
						onEditRules={
							shelf !== null && !shelfActions ? onEditRules : undefined
						}
						sourceMenu={sourceMenu}
					/>
					{!phone && (
						<ClearFilters shown={clearShown} onClear={onClearFilters} />
					)}
				</>
			}
			preserveChipOrder={filters.grouped}
			pinnedChip={
				filters.grouped && filters.menuGroup !== null
					? `group:${filters.menuGroup}`
					: undefined
			}
			chips={
				// A phone keeps its chips in Filter's sheet, so the find
				// field has the row and the books start high.
				!phone && (filters.chips.length > 0 || filters.grouped || extraChips)
					? [
							...filterExpressionNodes({ filters, phone }),
							...(extraChips || []),
						]
					: undefined
			}
			chipActions={barActions}
			controls={
				<>
					<SegmentedControl
						aria-label="Library view"
						items={VIEW_OPTIONS}
						value={view}
						onChange={onViewChange}
						selectOnFocus
					/>
					<PullDownButton
						label={
							phone ? (
								<SortGlyph />
							) : (
								<>
									<span className={styles.sortLead}>Sort</span>{" "}
									{sortButtonValue(sortOrder, seriesOrder)}
								</>
							)
						}
						accessibleLabel={phone ? "Sort" : undefined}
						menuLabel="Sort by"
						items={sortMenu}
					/>
					<PullDownButton
						label="View"
						menuLabel="View options"
						items={viewMenu}
					/>
					{touchSelection && (
						<button
							type="button"
							className={styles.selectPill}
							data-active={selectingBooks || undefined}
							aria-pressed={selectingBooks}
							onClick={() => {
								if (selectingBooks) onExitSelectMode();
								else onEnterSelectMode();
							}}
						>
							{selectingBooks ? "Done" : "Select"}
						</button>
					)}
				</>
			}
		/>
	);
};
