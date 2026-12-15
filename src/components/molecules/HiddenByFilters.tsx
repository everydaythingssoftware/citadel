import { Button } from "@/components/ui";
import { hiddenLine } from "@/lib/hidden-by-filters";
import styles from "./HiddenByFilters.module.css";

interface HiddenByFiltersProps {
	hidden: number;
	onClear: () => void;
}

/**
 * Under the books, stacked and centred: "5 more books are hidden by
 * filters.", and under it a real button to clear them.
 */
export const HiddenByFilters = ({ hidden, onClear }: HiddenByFiltersProps) =>
	hidden <= 0 ? null : (
		<div className={styles.block}>
			<p className={styles.line}>{hiddenLine(hidden)}</p>
			<Button variant="default" onClick={onClear}>
				Clear filters
			</Button>
		</div>
	);
