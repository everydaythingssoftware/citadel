import { useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { useBookPageFilters } from "@/lib/hooks/use-showing-page";
import { listBehindCarried } from "@/lib/list-return";
import { none, type Option, some } from "@/lib/option";
import type {
	LibraryBookSortOrderKey,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	CLEAN_QUERY_FIELD,
	carryQuery,
	leaveQuery,
	QUERY_DEBOUNCE_MS,
	type QueryField,
	queryArrived,
	queryFieldText,
	settleQuery,
	typeQuery,
	unwrittenQuery,
} from "@/lib/query-field";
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
	const router = useRouter();
	const names = useSubjectNames(view);
	const listBehind = useListBehind();

	const latest = useRef({ place, search, view, shelf, libraryId, listBehind });
	latest.current = { place, search, view, shelf, libraryId, listBehind };

	// The field's state is read by timers and by the history listener, which
	// must see it as it is now, not as their render captured it.
	const [field, setFieldState] = useState<QueryField>(CLEAN_QUERY_FIELD);
	const fieldRef = useRef(field);
	const setField = (next: QueryField) => {
		fieldRef.current = next;
		setFieldState(next);
	};
	const timerRef = useRef<number | undefined>(undefined);
	const stopTimer = () => {
		window.clearTimeout(timerRef.current);
		timerRef.current = undefined;
	};
	const mountedRef = useRef(true);
	// True while this page itself navigates, so the history listener can
	// tell that from Back, Forward and links.
	const navigatingRef = useRef(false);

	const show = (next: BookPageSearch, replace: boolean) => {
		// The list behind this page stays that many entries away as the page
		// replaces its entry, and one further as it adds one.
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

	/** Writes typed text to the URL, in place of the entry it was typed on. */
	const settle = () => {
		stopTimer();
		const current = latest.current;
		const settled = settleQuery(fieldRef.current, current.view.query);
		setField(settled.field);
		if (settled.write.isSome)
			show(
				withQuery(current.search, settled.write.value, current.view.base),
				true,
			);
	};

	/** The search as the field shows it, text not yet written included. */
	const shownSearch = (): BookPageSearch => {
		const current = latest.current;
		const unwritten = unwrittenQuery(fieldRef.current);
		return unwritten.isSome
			? withQuery(current.search, unwritten.value, current.view.base)
			: current.search;
	};

	/** A change of the search as a new history entry; text being typed goes along. */
	const change = (edit: (search: BookPageSearch) => BookPageSearch) => {
		const current = latest.current;
		if (sameSearch(edit(current.search), current.search)) return;
		const next = edit(shownSearch());
		stopTimer();
		setField(carryQuery(fieldRef.current, current.view.query));
		show(next, false);
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: view.query is the trigger — written text has arrived in the URL, or something else replaced it.
	useEffect(() => {
		const next = queryArrived(fieldRef.current);
		fieldRef.current = next;
		setFieldState(next);
	}, [view.query]);

	// Back, Forward or a link took the window elsewhere: text not yet written
	// must not land on the entry that shows now.
	useEffect(
		() =>
			router.history.subscribe(() => {
				if (navigatingRef.current) return;
				window.clearTimeout(timerRef.current);
				timerRef.current = undefined;
				const next = leaveQuery();
				fieldRef.current = next;
				setFieldState(next);
			}),
		[router],
	);

	// All Books was chosen: on All Books itself that may change nothing in
	// the URL, and the text being typed still has to go.
	const searchResets = useMenuRequests((state) => state.searchResets);
	const seenResetsRef = useRef(searchResets);
	useEffect(() => {
		if (seenResetsRef.current === searchResets) return;
		seenResetsRef.current = searchResets;
		window.clearTimeout(timerRef.current);
		timerRef.current = undefined;
		const next = leaveQuery();
		fieldRef.current = next;
		setFieldState(next);
	}, [searchResets]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			window.clearTimeout(timerRef.current);
		};
	}, []);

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
		stopTimer();
		setField(leaveQuery());
		show({}, true);
	};

	const revert = () => {
		stopTimer();
		setField(leaveQuery());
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
		text: queryFieldText(field, view.query),
		setText: (text) => {
			setField(typeQuery(text));
			stopTimer();
			timerRef.current = window.setTimeout(settle, QUERY_DEBOUNCE_MS);
		},
		clearText: () => {
			setField(typeQuery(""));
			settle();
		},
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
