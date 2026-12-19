import { Button } from "@/components/ui";
import {
	clearHiddenLabel,
	HIDDEN_BY,
	type HiddenBy,
	hiddenLine,
} from "@/lib/hidden-by-filters";
import styles from "./HiddenByFilters.module.css";

interface HiddenByFiltersProps {
	hidden: number;
	/** What hides them, for the line and its button. */
	by?: HiddenBy;
	onClear: () => void;
}

/**
 * Under the books, stacked and centred: "5 more books are hidden by
 * filters.", and under it a real button to clear them.
 */
export const HiddenByFilters = ({
	hidden,
	by = HIDDEN_BY.filters,
	onClear,
}: HiddenByFiltersProps) =>
	hidden <= 0 ? null : (
		<div className={styles.block}>
			<p className={styles.line}>{hiddenLine(hidden, by)}</p>
			<Button variant="default" onClick={onClear}>
				{clearHiddenLabel(by)}
			</Button>
		</div>
	);
