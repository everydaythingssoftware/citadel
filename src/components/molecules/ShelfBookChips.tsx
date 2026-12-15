import type { ReactNode } from "react";
import type { MemberList } from "@/lib/hooks/use-shelf-members";
import type { MemberChipDrop, MemberChipKind } from "@/lib/shelf-member-chips";
import type { UndoEntry } from "@/lib/undo-history";
import { ShelfBookChip } from "./ShelfBookChip";

/** One shelf book chip: its list, its actions, and its drop target. */
export interface ShelfBookChipEntry {
	id: string;
	kind: MemberChipKind;
	list: MemberList;
	onRemove: (id: string) => Promise<UndoEntry | null>;
	onClear: () => void;
	onMove?: () => void;
	drop?: MemberChipDrop;
	hasRules?: boolean;
}

/**
 * The page's shelf book chips as chip elements, one per slot: the edit
 * mode's "is any of" and "is none of", or a page's own "is none of".
 */
export const ShelfBookChips = ({
	chips,
	phone,
}: {
	chips: readonly ShelfBookChipEntry[];
	phone: boolean;
}): ReactNode[] =>
	chips.map(({ id, ...chip }) => (
		<ShelfBookChip key={id} {...chip} phone={phone} />
	));
