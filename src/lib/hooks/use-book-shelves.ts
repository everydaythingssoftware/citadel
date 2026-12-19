import { useEffect, useState } from "react";
import type { BookShelfPlacement } from "@/bindings";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { shelves as shelvesService } from "@/lib/services/shelves";

/** The shelves holding a book, with a source reason when one did. */
export const useBookShelves = (
	bookId: string,
): { placements: BookShelfPlacement[]; loading: boolean } => {
	const libraryId = useLibrarySelection().activeLibrary?.id ?? "";
	const [placements, setPlacements] = useState<BookShelfPlacement[]>([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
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
	}, [libraryId, bookId]);

	return { placements, loading };
};
