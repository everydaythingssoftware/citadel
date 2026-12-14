import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import {
	type BookPageSearch,
	type BookPageView,
	bookPageView,
	hideReadChange,
	type Place,
	placeLink,
	type ShowingPage,
	sameSearch,
	shelfForPlace,
	showingPageOf,
	sortOrderChange,
} from "@/lib/book-page";
import { useLibrarySelection } from "@/lib/hooks/use-library-selection";
import { useListBehind } from "@/lib/hooks/use-list-return";
import { listBehindCarried } from "@/lib/list-return";
import type { Option } from "@/lib/option";
import type {
	LibraryBookSortOrderKey,
	SmartShelf,
} from "@/lib/platform/settings/types";
import { useLibraryView } from "@/stores/library-view/store";
import { getBookPageFilterDelegate } from "@/stores/menu-requests/store";
import { useSettings } from "@/stores/settings/store";

const ALL_BOOKS: Place = { kind: "allBooks" };

/**
 * The book page that is showing, from the router's current match. The one
 * answer to "is this a book page, and which": the sidebar, the menu bar
 * and the shortcuts all ask here.
 */
export const useShowingPage = (): ShowingPage =>
	useRouterState({
		select: (state) => showingPageOf(state.matches.at(-1)),
		structuralSharing: true,
	});

export interface BookPageFilters {
	view: BookPageView;
	/** The page's shelf, when it is an available shelf's page. */
	shelf: Option<SmartShelf>;
	libraryId: string | undefined;
}

/**
 * A book page's effective view: its search over its shelf's saved filter
 * or, off a shelf's page, over the stored preferences.
 */
export const useBookPageFilters = (
	place: Place,
	search: BookPageSearch,
): BookPageFilters => {
	const shelves = useSettings((state) => state.smartShelves);
	const libraryId = useLibrarySelection().activeLibrary?.id;
	const sortOrder = useLibraryView((state) => state.sortOrder);
	const hideRead = useLibraryView((state) => state.hideRead);
	return useMemo(() => {
		const shelf = shelfForPlace(place, shelves, libraryId);
		return {
			shelf,
			libraryId,
			view: bookPageView({
				place,
				search,
				shelf,
				prefs: { sortOrder, hideRead },
			}),
		};
	}, [place, search, shelves, libraryId, sortOrder, hideRead]);
};

export interface ShowingBookFilters {
	sortOrder: LibraryBookSortOrderKey;
	hideRead: boolean;
	/** True when showing a shelf page whose shelf exists in this library. */
	onShelf: boolean;
	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
}

/**
 * Sort order and unread-only as the showing book page has them, and their
 * setters: what the menu bar ticks and changes. With no book page showing
 * they are the stored preferences.
 */
export const useShowingBookFilters = (): ShowingBookFilters => {
	const { bookPage, search } = useShowingPage();
	const navigate = useNavigate();
	const place = bookPage.kind === "page" ? bookPage.place : null;
	const { view, shelf } = useBookPageFilters(place ?? ALL_BOOKS, search);
	const listBehind = useListBehind();

	const show = (next: BookPageSearch) => {
		if (place === null || sameSearch(next, search)) return;
		// A filter change from the menu bar adds a history entry, so the
		// list behind stays one further back than this page's entry says.
		const carried = listBehindCarried(listBehind, false);
		void navigate({
			...placeLink(place),
			search: next,
			...(carried !== undefined ? { state: { listBehind: carried } } : {}),
		});
	};

	return {
		sortOrder: view.sortOrder,
		hideRead: view.hideRead,
		onShelf: shelf.isSome,
		setSortOrder: (sortOrder) => {
			const delegate = getBookPageFilterDelegate();
			if (delegate !== null) {
				delegate.setSortOrder(sortOrder);
				return;
			}
			const change = sortOrderChange(
				search,
				sortOrder,
				view.base,
				shelf.isSome,
			);
			if (change.preference.isSome)
				useLibraryView.getState().setSortOrder(change.preference.value);
			show(change.search);
		},
		setHideRead: (hideRead) => {
			const delegate = getBookPageFilterDelegate();
			if (delegate !== null) {
				delegate.setHideRead(hideRead);
				return;
			}
			const change = hideReadChange(search, hideRead, view.base, shelf.isSome);
			if (change.preference.isSome)
				useLibraryView.getState().setHideRead(change.preference.value);
			show(change.search);
		},
	};
};
