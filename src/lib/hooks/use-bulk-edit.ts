import { useMemo, useState } from "react";
import type { LibraryBook } from "@/bindings";
import { pluralize } from "@/lib/book-count";
import {
	type BulkEdit,
	bulkEditChanges,
	bulkUpdates,
	NO_BULK_EDIT,
	tagsOfBooks,
} from "@/lib/bulk-edit";
import { resolveSelectedBooks } from "@/lib/hooks/use-book-selection";
import { useLibraryActions, useTags } from "@/stores/library/store";

export interface BulkEditModel {
	open: boolean;
	/** "Edit 3 books". */
	title: string;
	/** "Apply to 3 books". */
	applyLabel: string;
	edit: BulkEdit;
	setEdit: (edit: BulkEdit) => void;
	/** Every tag the books have, to remove. */
	bookTags: string[];
	/** The library's tags, for adding. */
	tagSuggestions: string[];
	canApply: boolean;
	applying: boolean;
	error: string | null;
	/** Opens on the selected books, as they are now. */
	start: () => void;
	close: () => void;
	apply: () => Promise<void>;
}

/**
 * The bulk Edit… dialog: tags to add and remove, a series and a language
 * for every selected book. There is no bulk update in the backend, so it
 * updates the books one after another, then refreshes the grid once.
 */
export const useBulkEdit = (onApplied?: () => void): BulkEditModel => {
	const actions = useLibraryActions();
	const tags = useTags();
	const [books, setBooks] = useState<LibraryBook[] | null>(null);
	const [edit, setEditState] = useState<BulkEdit>(NO_BULK_EDIT);
	const [applying, setApplying] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const bookTags = useMemo(() => tagsOfBooks(books ?? []), [books]);
	const count = books?.length ?? 0;
	const close = () => {
		setBooks(null);
		setError(null);
	};
	return {
		open: books !== null,
		title: `Edit ${pluralize(count, "book")}`,
		applyLabel: `Apply to ${pluralize(count, "book")}`,
		edit,
		setEdit: (next) => {
			setEditState(next);
			setError(null);
		},
		bookTags,
		tagSuggestions: (tags ?? []).map((tag) => tag.name),
		canApply: bulkEditChanges(edit) && !applying,
		applying,
		error,
		start: () => {
			if (tags === null) void actions.loadTags();
			void resolveSelectedBooks().then((selected) => {
				if (selected.length === 0) return;
				setEditState(NO_BULK_EDIT);
				setError(null);
				setBooks(selected);
			});
		},
		close,
		apply: async () => {
			if (books === null || !bulkEditChanges(edit)) return;
			setApplying(true);
			try {
				await actions.updateBooks(bulkUpdates(books, edit));
				void actions.loadTags();
				void actions.loadSeries();
				close();
				onApplied?.();
			} catch (e) {
				setError(e instanceof Error ? e.message : String(e));
			} finally {
				setApplying(false);
			}
		},
	};
};
