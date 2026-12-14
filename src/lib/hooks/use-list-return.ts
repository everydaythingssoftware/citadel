import { useRouter, useRouterState } from "@tanstack/react-router";
import { type MouseEvent, useCallback, useState } from "react";
import { type Place, placePathname } from "@/lib/book-page";
import { useEntryKey } from "@/lib/hooks/use-entry-key";
import {
	type LinkClick,
	type ListRowOpened,
	listBehindOf,
	opensInThisTab,
	parseListRowOpened,
	returnedRowId,
	serializeListRowOpened,
} from "@/lib/list-return";
import { type PlaceSection, placeSection } from "@/lib/sidebar-navigation";

/**
 * How many history entries back the list this page was opened from is, if
 * it was opened from one of its rows; undefined when the entry was reached
 * any other way (the book drawer, a shelf, a typed URL, a reload of a
 * list, a library switch).
 */
export const useListBehind = (): number | undefined =>
	useRouterState({
		select: (state) => listBehindOf(state.location.state),
		structuralSharing: true,
	});

export interface SectionLink {
	/** The list the page sits under, as the heading shows it; null for none. */
	section: PlaceSection | null;
	/**
	 * A plain click on the section link goes back in history to the list's
	 * entry when the list is behind this page; otherwise the link is left to
	 * navigate to the list as it always did.
	 */
	onClick: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;
}

/**
 * The section link above a subject's name ("Authors ›"): the way up to the
 * list. When a row of that list opened this page, a plain click goes back
 * the entries it took to get here, so the list returns where it was left
 * with the row marked; a click that asks for another tab is the browser's.
 */
export const useSectionLink = (place: Place): SectionLink => {
	const router = useRouter();
	const listBehind = useListBehind();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const section = placeSection(place);
	// The number belongs to this page's own entry: a page that stayed put
	// while the router moved on must not use another entry's.
	const behind =
		section !== null && pathname === placePathname(place)
			? listBehind
			: undefined;

	const onClick = useCallback(
		(event: MouseEvent<HTMLAnchorElement>) => {
			if (behind === undefined || !opensInThisTab(event)) return;
			event.preventDefault();
			router.history.go(-behind);
		},
		[behind, router],
	);

	return { section, onClick: behind === undefined ? undefined : onClick };
};

const LIST_ROW_OPENED_KEY = "citadel:list-row-opened";

// Which list entry a row was opened from, and which row. Mirrored to
// sessionStorage so a reload keeps the marked row alongside the scroll and
// history state.
let rowOpened: ListRowOpened | null = null;

const readRowOpened = (): ListRowOpened | null => {
	if (rowOpened !== null) return rowOpened;
	try {
		rowOpened = parseListRowOpened(
			window.sessionStorage.getItem(LIST_ROW_OPENED_KEY),
		);
	} catch {
		return null;
	}
	return rowOpened;
};

const writeRowOpened = (next: ListRowOpened) => {
	rowOpened = next;
	try {
		window.sessionStorage.setItem(
			LIST_ROW_OPENED_KEY,
			serializeListRowOpened(next),
		);
	} catch {
		// Private/restricted storage; module state still handles in-session return.
	}
};

export interface ListRowReturn {
	/** The row whose page was open before coming back, if any. */
	currentRowId: string | null;
	/**
	 * Notes that a row's page is opening, before the navigation lands. A
	 * click that asks for another tab or window is not this list's page.
	 */
	noteRowOpened: (rowId: string | number, click?: LinkClick) => void;
}

/**
 * A list's side of the way back: `noteRowOpened` as a row opens its page,
 * and, when the list comes back at the entry a row was opened from, the row
 * to mark current. Back, Forward, the section link, the Back command and
 * the mouse's back button are all the same history move here.
 */
export const useListRowReturn = (): ListRowReturn => {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const entryKey = useEntryKey();
	const [currentRowId] = useState(() =>
		returnedRowId(readRowOpened(), pathname, entryKey),
	);

	const noteRowOpened = useCallback(
		(rowId: string | number, click?: LinkClick) => {
			if (click !== undefined && !opensInThisTab(click)) return;
			writeRowOpened({ listPath: pathname, entryKey, rowId: String(rowId) });
		},
		[pathname, entryKey],
	);

	return { currentRowId, noteRowOpened };
};
