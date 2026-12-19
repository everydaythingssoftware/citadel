import { useEffect, useState } from "react";
import type { BookShelfPlacement } from "@/bindings";
import { subscribeBookShelvesInvalidation } from "@/lib/book-shelves-invalidation";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { shelves as shelvesService } from "@/lib/services/shelves";

/**
 * The shelves holding a book, with a source reason when one did. Refetches
 * when shelves, their books or their sources change, and on window focus,
 * keeping the last list on screen meanwhile.
 */
export const useBookShelves = (
	bookId: string,
): { placements: BookShelfPlacement[]; loading: boolean } => {
	const libraryId = useLibrarySelection().activeLibrary?.id ?? "";
	const [placements, setPlacements] = useState<BookShelfPlacement[]>([]);
	const [loading, setLoading] = useState(true);
	const [revision, setRevision] = useState(0);

	useEffect(
		() => subscribeBookShelvesInvalidation(() => setRevision((at) => at + 1)),
		[],
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: another book or library starts over; a refetch keeps the last list.
	useEffect(() => {
		setLoading(true);
		setPlacements([]);
	}, [libraryId, bookId]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: revision is a trigger, bumped by any shelf, source or library change.
	useEffect(() => {
		let cancelled = false;
		shelvesService
			.listForBook(libraryId, bookId)
			.then((found) => {
				if (cancelled) return;
				setPlacements(found);
				setLoading(false);
			})
			.catch(() => {
				if (cancelled) return;
				setPlacements([]);
				setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [libraryId, bookId, revision]);

	return { placements, loading };
};
