import { matchRank } from "@/lib/suggestions";

export interface ComboOption {
	value: string;
	label: string;
	/** Always offered first, whatever is typed, e.g. "Keep each book’s language". */
	pinned?: boolean;
}

/**
 * The options to show for what's typed: pinned ones first, then labels
 * that match, best first (as completions rank them). Nothing typed shows
 * everything in its order.
 */
export const comboMatches = (
	options: readonly ComboOption[],
	typed: string,
): ComboOption[] => {
	const needle = typed.trim().toLowerCase();
	if (needle === "") return [...options];
	const pinned = options.filter((option) => option.pinned);
	const ranked = options
		.flatMap((option, index) => {
			if (option.pinned) return [];
			const rank = matchRank(option.label, needle);
			return rank === undefined ? [] : [{ option, rank, index }];
		})
		.sort((a, b) => a.rank - b.rank || a.index - b.index)
		.map(({ option }) => option);
	return [...pinned, ...ranked];
};
