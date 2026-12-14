import { useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui";
import { placeLink, showingPageOf, showsShelf } from "@/lib/book-page";
import { none, type Option, some } from "@/lib/option";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	setShelfSheetOpen,
	useMenuRequests,
} from "@/stores/menu-requests/store";
import {
	createSmartShelf,
	deleteSmartShelf,
	renameSmartShelf,
} from "@/stores/settings/actions";

/** The window, as far as deleting a shelf needs it. */
export interface ShelfPageExit {
	/** Whether the shelf's own page is showing now. */
	isShowing: (shelf: SmartShelf) => boolean;
	/** Leaves that page for All Books. */
	leave: () => void;
}

/**
 * Deletes a shelf; the books it showed stay in the library. If the shelf's
 * page is showing once it is gone, the window goes to All Books rather
 * than stay on a page with no shelf.
 */
export const deleteShelf = async (
	shelf: SmartShelf,
	page: ShelfPageExit,
): Promise<void> => {
	try {
		await deleteSmartShelf(shelf.id);
	} catch (error) {
		toast.show({
			title: `Couldn’t delete “${shelf.name}”`,
			message: error instanceof Error ? error.message : String(error),
		});
		return;
	}
	if (page.isShowing(shelf)) page.leave();
};

export interface ShelfRename {
	shelfId: string;
	draft: string;
	error: string | null;
}

export interface ShelfRenameActions {
	editing: Option<ShelfRename>;
	startRename: (shelf: SmartShelf) => void;
	editRename: (draft: string) => void;
	/** Enter and blur both commit, Finder style; Escape cancels. */
	commitRename: () => Promise<void>;
	cancelRename: () => void;
}

/** Inline rename of a sidebar shelf, from its right-click menu or F2. */
export const useShelfRename = (): ShelfRenameActions => {
	const [editing, setEditing] = useState<Option<ShelfRename>>(none());
	// Read by commitRename: the blur that follows Enter or Escape must see
	// the rename already finished, not the one its render captured.
	const current = useRef<Option<ShelfRename>>(none());
	const saving = useRef(false);
	const update = (next: Option<ShelfRename>) => {
		current.current = next;
		setEditing(next);
	};

	const commitRename = async () => {
		const open = current.current;
		if (!open.isSome || saving.current) return;
		saving.current = true;
		try {
			await renameSmartShelf(open.value.shelfId, open.value.draft);
			update(none());
		} catch (error) {
			const latest = current.current;
			if (latest.isSome && latest.value.shelfId === open.value.shelfId) {
				update(
					some({
						...latest.value,
						error: error instanceof Error ? error.message : String(error),
					}),
				);
			}
		} finally {
			saving.current = false;
		}
	};

	return {
		editing,
		startRename: (shelf) =>
			update(some({ shelfId: shelf.id, draft: shelf.name, error: null })),
		editRename: (draft) => {
			const open = current.current;
			if (open.isSome) update(some({ ...open.value, draft, error: null }));
		},
		commitRename,
		cancelRename: () => update(none()),
	};
};

export interface ShelfDelete {
	/** The shelf Delete… is asking about. */
	confirming: Option<SmartShelf>;
	requestDelete: (shelf: SmartShelf) => void;
	confirmDelete: () => void;
	cancelDelete: () => void;
}

/** Delete…, which asks once (ADR 0014: rare and deliberate). */
export const useShelfDelete = (): ShelfDelete => {
	const [confirming, setConfirming] = useState<Option<SmartShelf>>(none());
	const router = useRouter();
	const navigate = useNavigate();
	const page: ShelfPageExit = {
		isShowing: (shelf) =>
			showsShelf(showingPageOf(router.state.matches.at(-1)).bookPage, shelf.id),
		// Replacing, so Back doesn't return to the page of a shelf that is gone.
		leave: () => void navigate({ to: "/", replace: true }),
	};
	return {
		confirming,
		requestDelete: (shelf) => setConfirming(some(shelf)),
		confirmDelete: () => {
			if (!confirming.isSome) return;
			setConfirming(none());
			void deleteShelf(confirming.value, page);
		},
		cancelDelete: () => setConfirming(none()),
	};
};

export interface NewShelfSheet {
	open: boolean;
	name: string;
	error: string | null;
	/** A shelf needs a name. */
	canSave: boolean;
	show: () => void;
	close: () => void;
	editName: (name: string) => void;
	/** Saves the shelf and goes to its page. */
	save: () => Promise<void>;
}

/**
 * The "Save as shelf" sheet of a book page, which Library > New Shelf…
 * opens too. `filterToSave` gives what the page shows when Save is pressed.
 */
export const useNewShelfSheet = (
	filterToSave: () => SmartShelfFilter,
): NewShelfSheet => {
	const navigate = useNavigate();
	const open = useMenuRequests((state) => state.shelfSheetOpen);
	const [name, setName] = useState("");
	const [error, setError] = useState<string | null>(null);

	// The sheet is the page's: leaving the page closes it.
	useEffect(() => () => setShelfSheetOpen(false), []);

	const close = () => {
		setShelfSheetOpen(false);
		setName("");
		setError(null);
	};

	const trimmed = name.trim();
	return {
		open,
		name,
		error,
		canSave: trimmed.length > 0,
		show: () => setShelfSheetOpen(true),
		close,
		editName: (next) => {
			setName(next);
			setError(null);
		},
		save: async () => {
			if (trimmed.length === 0) return;
			try {
				const shelf = await createSmartShelf(trimmed, filterToSave());
				close();
				void navigate(placeLink({ kind: "shelf", id: shelf.id }));
			} catch (cause) {
				setError(cause instanceof Error ? cause.message : String(cause));
			}
		},
	};
};
