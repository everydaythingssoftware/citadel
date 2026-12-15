import { useRef } from "react";
import {
	type BulkItem,
	BULK_BAR_MIN,
	phoneBulkItems,
} from "@/lib/bulk-actions";
import { useBulkFold } from "@/lib/hooks/use-bulk-fold";
import { usePresence } from "@/lib/hooks/use-presence";
import { BulkBarView } from "./BulkBarView";

interface BulkBarProps {
	/** Books selected; the bar shows from one. */
	count: number;
	items: readonly BulkItem[];
	/** A phone: the count, compact icon actions, More if needed, and ×. */
	phone: boolean;
	onDeselect: () => void;
	/**
	 * Width covered on the right, by the details drawer one selected book
	 * opens: the bar centres in what is left, so it never runs under it.
	 */
	rightInset?: number;
}

/**
 * The bulk action bar wired to its presence animation and width fold. It
 * slides up from below the window's edge as the selection starts, and back
 * down as it ends; a changing count doesn't move it.
 */
export const BulkBar = ({
	count,
	items,
	phone,
	onDeselect,
	rightInset = 0,
}: BulkBarProps) => {
	const shown = count >= BULK_BAR_MIN;
	const presence = usePresence(shown);
	// On its way out it keeps showing what it last offered.
	const last = useRef({ count, items });
	if (shown) last.current = { count, items };
	const { count: drawnCount, items: drawnItems } = last.current;
	const fold = useBulkFold(
		drawnItems.map((item) => item.id),
		rightInset,
	);
	if (!presence.mounted) return null;
	const phoneLayout = phone ? phoneBulkItems(drawnItems) : null;
	const inline = phoneLayout
		? phoneLayout.inline
		: drawnItems.slice(0, fold.shown);
	const folded = phoneLayout
		? phoneLayout.folded
		: drawnItems.slice(inline.length);
	return (
		<BulkBarView
			count={drawnCount}
			items={drawnItems}
			inline={inline}
			folded={folded}
			phone={phone}
			leaving={presence.leaving}
			rightInset={rightInset}
			barRef={fold.bar}
			measureRef={fold.measure}
			onExited={presence.onExited}
			onDeselect={onDeselect}
		/>
	);
};
