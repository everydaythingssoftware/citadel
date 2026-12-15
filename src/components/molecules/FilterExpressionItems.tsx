import type { ReactNode } from "react";
import { setMatch } from "@/lib/filter-expression";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { FilterChip } from "./FilterChip";
import { FilterGroupTray } from "./FilterGroupTray";
import { FilterExpressionRow } from "./FilterGroupTrayView";

/**
 * The filter bar's chips as slots: flat filters keep the exact same chips
 * as before, while a grouped expression lays out trays and joining words.
 */
export const filterExpressionNodes = ({
	filters,
	phone = false,
}: {
	filters: BookFilters;
	phone?: boolean;
}): ReactNode[] => {
	if (!filters.grouped)
		return filters.chips.map((chip) => (
			<FilterChip key={chip.key} chip={chip} filters={filters} phone={phone} />
		));
	return filters.expressionView.items.map((entry, index) => {
		const key =
			entry.kind === "condition" ? entry.chip.key : `group:${entry.item}`;
		const content =
			entry.kind === "condition" ? (
				<FilterChip chip={entry.chip} filters={filters} phone={phone} />
			) : (
				<FilterGroupTray
					filters={filters}
					group={entry.group}
					groupItem={entry.item}
					chips={entry.chips}
					autoAnchor
				/>
			);
		return (
			<FilterExpressionRow
				key={key}
				match={filters.match}
				showJoin={filters.match === "any" && index > 0}
				onMatchChange={(match) =>
					filters.applyExpression(setMatch(filters.expression, match))
				}
			>
				{content}
			</FilterExpressionRow>
		);
	});
};
