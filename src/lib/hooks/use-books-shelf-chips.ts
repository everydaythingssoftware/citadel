import { useMemo, type ReactNode } from "react";
import {
	ShelfBookChips,
	type ShelfBookChipEntry,
} from "@/components/molecules/ShelfBookChips";
import type { OpenShelf } from "@/lib/hooks/use-open-shelf";
import { currentShownBooks } from "@/lib/hooks/use-book-selection";
import {
	useDraggedBooks,
	useShelfDropTarget,
} from "@/lib/hooks/use-shelf-drop";
import {
	type MemberList,
	usePageLeftOutRows,
	useShelfLayerLeftOutRows,
	useShelfMemberRows,
} from "@/lib/hooks/use-shelf-members";
import type { Option } from "@/lib/option";
import {
	chipDropKey,
	layerLeaveOutKey,
	PAGE_LEAVE_OUT_KEY,
} from "@/lib/shelf-drop";
import {
	leaveOutChip,
	MEMBER_CHIP,
	memberDropOffers,
	shelfChipDrop,
} from "@/lib/shelf-member-chips";
import type { ShelfMembers } from "@/lib/shelf-members";

/** A chip that is only a drop target has no books of its own to show. */
const NO_MEMBER_LIST: MemberList = { books: [], count: 0 };

export interface BooksShelfChipsOptions {
	openShelf: Option<OpenShelf>;
	/** A shelf's "Book is any of" and "Book is none of" chips, in edit mode. */
	editingMembers: boolean;
	/** Something besides the page's place narrows the grid. */
	filtered: boolean;
	hasRules: boolean;
	layerExcluded: readonly string[];
	leftOutBooks: readonly string[];
	effectiveMembers: ShelfMembers;
	libraryId: string | undefined;
	phone: boolean;
}

/**
 * The page's shelf book chips, ready as chip elements: the edit mode's
 * "is any of" and "is none of", or a page's own "is none of" outside it.
 */
export const useBooksShelfChips = ({
	openShelf,
	editingMembers,
	filtered,
	hasRules,
	layerExcluded,
	leftOutBooks,
	effectiveMembers,
	libraryId,
	phone,
}: BooksShelfChipsOptions): ReactNode[] | null => {
	const memberRows = useShelfMemberRows(
		openShelf.isSome ? openShelf.value.shelf : null,
		editingMembers,
		libraryId,
	);
	const memberShelfId = openShelf.isSome ? openShelf.value.shelf.id : "";
	const includedDrop = useShelfDropTarget(
		chipDropKey(memberShelfId),
		libraryId,
	);
	const excludedKey = openShelf.isSome
		? editingMembers
			? chipDropKey(memberShelfId, "excluded")
			: layerLeaveOutKey(memberShelfId)
		: PAGE_LEAVE_OUT_KEY;
	const excludedDrop = useShelfDropTarget(excludedKey, libraryId);
	const dragged = useDraggedBooks();
	const dropOffers = useMemo(() => {
		if (dragged.length === 0)
			return { [MEMBER_CHIP.included]: false, [MEMBER_CHIP.excluded]: false };
		const onGrid = new Set(
			currentShownBooks().flatMap((book) => (book ? [book.id] : [])),
		);
		return memberDropOffers({
			dragged,
			onShelf: (id) => onGrid.has(id) || effectiveMembers.included.includes(id),
			leftOut: (id) => effectiveMembers.excluded.includes(id),
		});
	}, [dragged, effectiveMembers]);
	const showIncludedChip =
		memberRows.included.count > 0 ||
		(includedDrop.dragging && dropOffers.included);
	const showExcludedChip =
		memberRows.excluded.count > 0 ||
		(excludedDrop.dragging && dropOffers.excluded);
	const memberChips: ShelfBookChipEntry[] | null =
		editingMembers && openShelf.isSome
			? [
					...(showIncludedChip
						? [
								{
									id: MEMBER_CHIP.included,
									kind: MEMBER_CHIP.included,
									list: memberRows.included,
									onRemove: memberRows.unInclude,
									onClear: memberRows.clearIncluded,
									onMove: () => memberRows.move("included"),
									drop: shelfChipDrop(
										includedDrop,
										chipDropKey(openShelf.value.shelf.id),
										dropOffers.included,
									),
									hasRules,
								},
							]
						: []),
					...(showExcludedChip
						? [
								{
									id: MEMBER_CHIP.excluded,
									kind: MEMBER_CHIP.excluded,
									list: memberRows.excluded,
									onRemove: memberRows.putBack,
									onClear: memberRows.clearExcluded,
									onMove: () => memberRows.move("excluded"),
									drop: shelfChipDrop(
										excludedDrop,
										excludedKey,
										dropOffers.excluded,
									),
									hasRules,
								},
							]
						: []),
				]
			: null;
	// Outside edit mode, "Book is none of" alone: on a shelf, a place to
	// drop books to leave them out; off it, a filter for now.
	const pageRows = usePageLeftOutRows(!openShelf.isSome);
	const leaveOut = leaveOutChip({
		onShelf: openShelf.isSome,
		editing: editingMembers,
		filtered,
		leftOut: openShelf.isSome ? layerExcluded.length : leftOutBooks.length,
		dropping: excludedDrop.dragging && dropOffers.excluded,
	});
	const layerRows = useShelfLayerLeftOutRows(
		memberShelfId,
		layerExcluded,
		openShelf.isSome && leaveOut === "list",
	);
	const leftOutRows = openShelf.isSome ? layerRows : pageRows;
	const leaveOutChips: ShelfBookChipEntry[] | null =
		leaveOut === null
			? null
			: [
					{
						id: MEMBER_CHIP.excluded,
						kind: MEMBER_CHIP.excluded,
						list: leaveOut === "list" ? leftOutRows.excluded : NO_MEMBER_LIST,
						onRemove: leftOutRows.putBack,
						onClear: leftOutRows.clearExcluded,
						drop: shelfChipDrop(excludedDrop, excludedKey, dropOffers.excluded),
					},
				];
	const entries =
		memberChips !== null && memberChips.length > 0
			? memberChips
			: leaveOutChips;
	return entries === null ? null : ShelfBookChips({ chips: entries, phone });
};
