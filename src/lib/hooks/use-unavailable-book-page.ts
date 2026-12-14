import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import {
	type UnavailablePage,
	type UnavailablePageCopy,
	unavailablePageCopy,
	unavailablePageExit,
} from "@/lib/book-page";
import {
	setShelfSheetOpen,
	useMenuRequests,
} from "@/stores/menu-requests/store";

export interface UnavailableBookPage {
	copy: UnavailablePageCopy;
	/** The way out: the subject's list, or All Books from a shelf. */
	leave: () => void;
}

/**
 * A book page that can't show its books. It has no search field and no
 * shelf sheet, so Find and New Shelf… asked of it are dropped rather than
 * left to fire on the next book page.
 */
export const useUnavailableBookPage = (
	what: UnavailablePage,
): UnavailableBookPage => {
	const navigate = useNavigate();
	const findPending = useMenuRequests((state) => state.findPending);
	const shelfSheetOpen = useMenuRequests((state) => state.shelfSheetOpen);
	useEffect(() => {
		if (findPending) useMenuRequests.setState({ findPending: false });
		if (shelfSheetOpen) setShelfSheetOpen(false);
	}, [findPending, shelfSheetOpen]);

	return {
		copy: unavailablePageCopy(what),
		leave: () => void navigate(unavailablePageExit(what)),
	};
};
