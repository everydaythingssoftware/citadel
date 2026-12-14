import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "@/components/ui";
import {
	afterLibrarySwitch,
	type BookPageSearch,
	type BookPageTitle,
	type BookPageToken,
	type BookPageView,
	bookPageTitle,
	bookPageTokens,
	hideReadChange,
	mergedShelfFilter,
	type Place,
	placeLink,
	type Subject,
	type SubjectNames,
	sameSearch,
	sortOrderChange,
	subjectListLink,
	withoutCustomId,
	withoutCustomIds,
	withQuery,
} from "@/lib/book-page";
import { useListBehind } from "@/lib/hooks/use-list-return";
import { useOnLibraryFlip } from "@/lib/hooks/use-on-library-flip";
import { useQueryField } from "@/lib/hooks/use-query-field";
import { useBookPageFilters } from "@/lib/hooks/use-showing-page";
import { listBehindCarried } from "@/lib/list-return";
import { none, type Option, some } from "@/lib/option";
import type {
	LibraryBookSortOrderKey,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { shelfFilterOf } from "@/lib/shelves";
import {
	useAuthors,
	useLibraryActions,
	useLibraryReady,
	usePublishers,
	usePublishersError,
	usePublishersLoading,
	useSeriesList,
	useTags,
	useTagsError,
	useTagsLoading,
} from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import {
	registerBookPageFilterDelegate,
	useMenuRequests,
} from "@/stores/menu-requests/store";
import { updateSmartShelf } from "@/stores/settings/actions";
import { useSettings } from "@/stores/settings/store";

/** What a customised shelf's page can do with its changes. */
export interface ShelfChanges {
	/** Saves what the page shows as the shelf's filter. */
	update: () => void;
	/** Goes back to the shelf as saved. */
	revert: () => void;
}

export interface BookPageModel {
	place: Place;
	/** The heading: the subject's or shelf's name, or that there is none. */
	title: BookPageTitle;
	/** What the book query takes. Its `query` is the URL's text. */
	view: BookPageView;
	/** The search field's filter tokens. */
	tokens: BookPageToken[];
	/** What the search field shows: ahead of `view.query` while typing. */
	text: string;
	/** Typing: shows at once and reaches the URL after a pause. */
	setText: (text: string) => void;
	/** Empties the search text, at once. */
	clearText: () => void;
	setSortOrder: (sortOrder: LibraryBookSortOrderKey) => void;
	setHideRead: (hideRead: boolean) => void;
	/** Removes one filter the viewer added. */
	removeCustom: (subject: Subject) => void;
	/** Removes every filter the viewer added. */
	clearCustom: () => void;
	/** Update and Revert, on a shelf's page that differs from the shelf. */
	shelfChanges: Option<ShelfChanges>;
	/** Whether the page is an available shelf's. */
	onShelf: boolean;
	/** The filter a shelf saved from this page gets. */
	filterToSave: () => SmartShelfFilter;
}

/**
 * The names of the library's authors, series, tags and publishers, each
 * list `null` until it has loaded. Tags and publishers load on demand:
 * here, whenever the page shows one.
 */
const useSubjectNames = (view: BookPageView): SubjectNames => {
	const actions = useLibraryActions();
	const libraryReady = useLibraryReady();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const tagsLoading = useTagsLoading();
	const tagsError = useTagsError();
	const publishers = usePublishers();
	const publishersLoading = usePublishersLoading();
	const publishersError = usePublishersError();
	const wantsTags = view.tagIds.length > 0;
	const wantsPublishers = view.publisherIds.length > 0;

	useEffect(() => {
		if (!libraryReady) return;
		if (wantsTags && tags === null && !tagsLoading && tagsError === null)
			void actions.loadTags();
		if (
			wantsPublishers &&
			publishers === null &&
			!publishersLoading &&
			publishersError === null
		)
			void actions.loadPublishers();
	}, [
		libraryReady,
		wantsTags,
		wantsPublishers,
		tags,
		tagsLoading,
		tagsError,
		publishers,
		publishersLoading,
		publishersError,
		actions,
	]);

	// The store holds empty author and series lists before the library has
	// loaded, which must not read as "no such author".
	return useMemo(
		() => ({
			authors: libraryReady ? authors : null,
			series: libraryReady ? series : null,
			tags,
			publishers,
		}),
		[libraryReady, authors, series, tags, publishers],
	);
};

/**
 * One book page: its effective view from the place and the URL's search,
 * and everything that changes it. Text is written to the URL's `q`; sort
 * and unread-only to the URL on a shelf's page and to the stored
 * preferences elsewhere. Adding or removing a filter, sort and unread-only
 * make a history entry each; typing replaces the entry it is on.
 */
export const useBookPage = (
	place: Place,
	search: BookPageSearch,
): BookPageModel => {
	const { view, shelf, libraryId } = useBookPageFilters(place, search);
	const navigate = useNavigate();
	const names = useSubjectNames(view);
	const listBehind = useListBehind();
	const searchResets = useMenuRequests((state) => state.searchResets);

	const latest = useRef({ place, search, view, shelf, libraryId, listBehind });
	latest.current = { place, search, view, shelf, libraryId, listBehind };

	const mountedRef = useRef(true);
	const navigatingRef = useRef(false);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const show = (next: BookPageSearch, replace: boolean) => {
		const carried = listBehindCarried(latest.current.listBehind, replace);
		navigatingRef.current = true;
		try {
			void navigate({
				...placeLink(latest.current.place),
				search: next,
				replace,
				...(carried !== undefined ? { state: { listBehind: carried } } : {}),
			});
		} finally {
			navigatingRef.current = false;
		}
	};

	const queryField = useQueryField({
		urlQuery: view.query,
		onSettle: (text) => {
			const current = latest.current;
			show(withQuery(current.search, text, current.view.base), true);
		},
		isSelfNavigating: () => navigatingRef.current,
		resetToken: searchResets,
	});

	/** The search as the field shows it, text not yet written included. */
	const shownSearch = (): BookPageSearch => {
		const current = latest.current;
		const unwritten = queryField.unwritten();
		return unwritten.isSome
			? withQuery(current.search, unwritten.value, current.view.base)
			: current.search;
	};

	/** A change of the search as a new history entry; text being typed goes along. */
	const change = (edit: (search: BookPageSearch) => BookPageSearch) => {
		const current = latest.current;
		if (sameSearch(edit(current.search), current.search)) return;
		const next = edit(shownSearch());
		queryField.carry();
		show(next, false);
	};

	// Ids belong to one library: a switch leaves a subject's page for its
	// list, a shelf of the old library for All Books, and drops added ids.
	// None of these carry the list behind: a list of the old library is not
	// a way back from the new one, so the section link navigates afresh.
	useOnLibraryFlip(
		useCallback(() => {
			const current = latest.current;
			const after = afterLibrarySwitch(
				current.place,
				useSettings
					.getState()
					.smartShelves.find(
						(candidate) =>
							current.place.kind === "shelf" &&
							candidate.id === current.place.id,
					),
				current.search,
			);
			switch (after.kind) {
				case "stay":
					return;
				case "subjectList":
					void navigate({ ...subjectListLink(after.subject), replace: true });
					return;
				case "allBooks":
					void navigate({ to: "/", replace: true });
					return;
				case "search":
					void navigate({
						...placeLink(current.place),
						search: after.search,
						replace: true,
					});
			}
		}, [navigate]),
	);

	const update = async () => {
		const current = latest.current;
		if (!current.shelf.isSome) return;
		const saved = current.shelf.value;
		try {
			await updateSmartShelf(
				saved.id,
				mergedShelfFilter(saved.filter, shownSearch(), current.libraryId),
			);
		} catch (error) {
			toast.show({
				title: `Couldn’t update “${saved.name}”`,
				message: error instanceof Error ? error.message : String(error),
			});
			return;
		}
		if (!mountedRef.current) return;
		queryField.drop();
		show({}, true);
	};

	const revert = () => {
		queryField.drop();
		show({}, false);
	};

	const setSortOrder = (sortOrder: LibraryBookSortOrderKey) => {
		const current = latest.current;
		const edit = (s: BookPageSearch) =>
			sortOrderChange(s, sortOrder, current.view.base, current.shelf.isSome);
		const { preference } = edit(current.search);
		if (preference.isSome)
			useLibraryView.getState().setSortOrder(preference.value);
		change((s) => edit(s).search);
	};

	const setHideRead = (hideRead: boolean) => {
		const current = latest.current;
		const edit = (s: BookPageSearch) =>
			hideReadChange(s, hideRead, current.view.base, current.shelf.isSome);
		const { preference } = edit(current.search);
		if (preference.isSome)
			useLibraryView.getState().setHideRead(preference.value);
		change((s) => edit(s).search);
	};

	const filterHandlersRef = useRef({ setSortOrder, setHideRead });
	filterHandlersRef.current = { setSortOrder, setHideRead };

	// Register this book page's sort/unread handlers so menu-bar commands
	// carry any text still waiting in the 200 ms search debounce.
	useEffect(
		() =>
			registerBookPageFilterDelegate({
				setSortOrder: (sortOrder) =>
					filterHandlersRef.current.setSortOrder(sortOrder),
				setHideRead: (hideRead) =>
					filterHandlersRef.current.setHideRead(hideRead),
			}),
		[],
	);

	const onShelf = shelf.isSome;
	return {
		place,
		title: bookPageTitle(place, names, shelf),
		view,
		tokens: useMemo(
			() => bookPageTokens(place, view, names),
			[place, view, names],
		),
		text: queryField.text,
		setText: queryField.setText,
		clearText: queryField.clear,
		setSortOrder,
		setHideRead,
		removeCustom: (subject) =>
			change((current) => withoutCustomId(current, subject)),
		clearCustom: () => change(withoutCustomIds),
		shelfChanges: view.customised
			? some({ update: () => void update(), revert })
			: none(),
		onShelf,
		filterToSave: () => {
			const current = latest.current;
			return current.shelf.isSome
				? mergedShelfFilter(
						current.shelf.value.filter,
						current.search,
						current.libraryId,
					)
				: shelfFilterOf(current.view, current.libraryId);
		},
	};
};
