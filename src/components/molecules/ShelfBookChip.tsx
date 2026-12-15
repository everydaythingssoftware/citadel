import { useRef } from "react";
import type { MemberList } from "@/lib/hooks/use-shelf-members";
import { useMemberPopover } from "@/lib/hooks/use-member-popover";
import type { MemberChipDrop, MemberChipKind } from "@/lib/shelf-member-chips";
import type { UndoEntry } from "@/lib/undo-history";
import { useCoverThumbsMap } from "@/stores/library/store";
import { ShelfBookChipView } from "./ShelfBookChipView";

interface ShelfBookChipProps {
	kind: MemberChipKind;
	list: MemberList;
	onRemove: (id: string) => Promise<UndoEntry | null>;
	/** ×: the whole list goes, with Edit > Undo. */
	onClear: () => void;
	/**
	 * The operator: the books move to the other list, with Edit > Undo.
	 * Without it, as on a page's own "is none of" off a shelf, the operator
	 * is words only.
	 */
	onMove?: () => void;
	/**
	 * Books dropped on it: "is any of" adds them to the shelf, "is none of"
	 * leaves them out.
	 */
	drop?: MemberChipDrop;
	/** Whether the shelf also has filter rules ("Always include" vs "Include"). */
	hasRules?: boolean;
	phone: boolean;
}

/**
 * A shelf book chip wired to its member popover and cover thumbnails. Both
 * chips take covers dragged onto them, and while books are dragged onto an
 * empty list, a dashed chip stands ready for the first.
 */
export const ShelfBookChip = ({
	kind,
	list,
	onRemove,
	onClear,
	onMove,
	drop,
	hasRules = true,
	phone,
}: ShelfBookChipProps) => {
	const popover = useMemberPopover(list, onRemove);
	const coverThumbs = useCoverThumbsMap();
	const opener = useRef<HTMLButtonElement | null>(null);
	const openFrom = (button: HTMLButtonElement) => {
		opener.current = button;
		popover.setOpen(true);
	};
	const returnFocus = (event: Event) => {
		event.preventDefault();
		opener.current?.focus();
	};
	return (
		<ShelfBookChipView
			kind={kind}
			list={list}
			hasRules={hasRules}
			phone={phone}
			drop={drop}
			coverThumbs={coverThumbs}
			open={popover.open}
			rows={popover.rows}
			onOpenChange={popover.setOpen}
			onOpenValues={openFrom}
			onRemoveBook={popover.remove}
			onUndoBook={popover.undo}
			onClear={onClear}
			onMove={onMove}
			onCloseAutoFocus={returnFocus}
		/>
	);
};
