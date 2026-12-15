import { useEffect, useRef } from "react";
import { registerChipDropTarget } from "@/lib/chip-pointer-drag";
import {
	type FilterMatch,
	removeItem,
	setMatch,
} from "@/lib/filter-expression";
import { type ExpressionGroupChip, ungroup } from "@/lib/filter-groups";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { FilterChip } from "./FilterChip";
import { FilterGroupTrayView, type TrayChipSlot } from "./FilterGroupTrayView";

export { FilterJoinWord } from "./FilterGroupTrayView";

export interface FilterGroupTrayProps {
	filters: BookFilters;
	group: { match: FilterMatch };
	groupItem: number;
	chips: readonly ExpressionGroupChip[];
	/** An inset card, for the phone's filter sheet. */
	card?: boolean;
	/** Anchors an auto-opened Filter menu to this tray once it mounts. */
	autoAnchor?: boolean;
}

/**
 * A filter group wired to the page's filters: drag target, menu anchor, and
 * expression edits.
 */
export const FilterGroupTray = ({
	filters,
	group,
	groupItem,
	chips,
	card = false,
	autoAnchor = false,
}: FilterGroupTrayProps) => {
	const trayRef = useRef<HTMLDivElement | null>(null);
	const { menuOpen, menuGroup, menuAnchor, openMenuForGroup } = filters;
	useEffect(() => {
		if (card) return;
		return registerChipDropTarget(trayRef.current, {
			groupItem,
			target: { kind: "group", item: groupItem },
		});
	}, [card, groupItem]);
	useEffect(() => {
		if (card || !autoAnchor) return;
		if (menuOpen || menuGroup !== groupItem || menuAnchor !== null) return;
		const frame = requestAnimationFrame(() => {
			const tray = trayRef.current;
			if (tray !== null && tray.getBoundingClientRect().width > 0) {
				openMenuForGroup(groupItem, tray);
			}
		});
		return () => cancelAnimationFrame(frame);
	}, [
		card,
		autoAnchor,
		menuOpen,
		menuGroup,
		menuAnchor,
		groupItem,
		openMenuForGroup,
	]);
	const getAnchor = () => (card ? null : trayRef.current);
	const active = menuGroup === groupItem;
	const chipSlots: TrayChipSlot[] = chips.map((entry) => ({
		key: entry.chip.key,
		content: <FilterChip chip={entry.chip} filters={filters} phone={card} />,
	}));
	return (
		<FilterGroupTrayView
			group={group}
			chips={chipSlots}
			card={card}
			active={active}
			trayRef={trayRef}
			onToggleAddFilter={() => {
				if (active) {
					filters.setMenuGroup(null);
					return;
				}
				filters.openMenuForGroup(groupItem, getAnchor());
			}}
			onOpenMenuForGroup={() =>
				filters.openMenuForGroup(groupItem, getAnchor())
			}
			onMatchChange={(match) =>
				filters.applyExpression(setMatch(filters.expression, match, groupItem))
			}
			onUngroup={() =>
				filters.applyExpression(ungroup(filters.expression, groupItem))
			}
			onRemoveGroup={() =>
				filters.applyExpression(removeItem(filters.expression, groupItem))
			}
		/>
	);
};
