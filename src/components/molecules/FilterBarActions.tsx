import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";
import {
	FilterBarActionsView,
	type FilterBarActionsProps,
} from "./FilterBarActionsView";

export type { ShortcutLabel } from "./FilterBarActionsView";

/** Filter-bar actions wired to the live pointer capability. */
export const FilterBarActions = (props: FilterBarActionsProps) => (
	<FilterBarActionsView {...props} coarsePointer={useCoarsePointer()} />
);
