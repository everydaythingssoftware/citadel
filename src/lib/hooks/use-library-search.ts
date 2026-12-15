import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
	type ChangeEvent,
	type KeyboardEvent,
	useCallback,
	useMemo,
	useState,
} from "react";
import {
	NO_VIEW_FILTER_STATE,
	type ViewFilterState,
} from "@/lib/filter-conditions";
import {
	type FilterTargetMode,
	useFilterTarget,
} from "@/lib/hooks/use-filter-target";
import { useOpenShelf } from "@/lib/hooks/use-open-shelf";
import { useShelfEditing } from "@/lib/hooks/use-shelf-edit-mode";
import {
	addSuggestionToExpression,
	type LocationNames,
	type Suggestion,
	type SuggestionGroup,
	searchSuggestions,
} from "@/lib/navigation/location";
import { routeNavigation } from "@/lib/navigation/place-navigation";
import { isBooksPath, routeAtLocation } from "@/lib/navigation/place-routes";
import { shelfIdAtPath, shelfNavigation } from "@/lib/navigation/shelf-routes";
import { layerWithRoute } from "@/lib/shelf-layer";
import { type BookRouteFilters, shownFromShelfFilter } from "@/lib/shelves";
import {
	layerFor,
	setEditingShelfShown,
	setShelfLayer,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import {
	useAuthors,
	useLibraryActions,
	useLibraryReady,
	usePublishers,
	useSeriesList,
	useTags,
} from "@/stores/library/store";
import { useLibraryView } from "@/stores/library-view/store";
import { useViewTags } from "@/stores/library-view/view-tags";
import {
	librarySearchInput,
	listSectionFor,
	useListSearch,
} from "@/stores/library-view/search";

export interface LibrarySearchRow {
	id: string;
	suggestion: Suggestion;
	highlighted: boolean;
	onChoose: () => void;
}

export interface LibrarySearchGroup {
	heading: string;
	rows: LibrarySearchRow[];
}

export interface LibrarySearchModel {
	inputRef: typeof librarySearchInput;
	value: string;
	groups: LibrarySearchGroup[];
	/** The highlighted suggestion's DOM id, for aria-activedescendant. */
	activeId: string | undefined;
	listId: string;
	onChange: (event: ChangeEvent<HTMLInputElement>) => void;
	onFocus: () => void;
	onBlur: () => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
	/** The field's ×: empties the search. */
	clear: () => void;
}

const LIST_ID = "library-search-suggestions";
const rowId = (index: number) => `${LIST_ID}-${index}`;

/**
 * The window's one find field, which each page shows in its find row. On
 * the library it searches titles and authors within the page's place and
 * filters; on a list page it narrows that list. Typing also offers places
 * to go to and filters to add: "fant" offers the tag Fantasy.
 */
export const useLibrarySearch = (): LibrarySearchModel => {
	const navigate = useNavigate();
	const { location } = useRouterState();
	const section = listSectionFor(location.pathname);
	const onLibrary = isBooksPath(location.pathname);
	const route = useMemo(() => {
		const shown = routeAtLocation(location.pathname, location.search);
		return shown.isSome ? shown.value : {};
	}, [location.pathname, location.search]);

	const viewQuery = useLibraryView((s) => s.query);
	const setViewQuery = useLibraryView((s) => s.setQuery);
	const pageHideRead = useLibraryView((s) => s.hideRead);
	const pageReadState = useLibraryView((s) => s.readState);
	// On a shelf out of edit mode, typing narrows it for now (shelf-layer)
	// and leaves its own search, part of its rules, as saved. In edit mode it
	// edits the Shelf rules draft instead, never the View-filter URL.
	const openShelf = useOpenShelf();
	const editing = useShelfEditing(openShelf);
	const shelfRouteId = shelfIdAtPath(location.pathname);
	const shelfRouteShelfId = shelfRouteId.isSome ? shelfRouteId.value : null;
	const editingDraft = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingDraft
			: null,
	);
	const layerShelfId =
		onLibrary && openShelf.isSome && !editing ? openShelf.value.shelf.id : null;
	const layer = useShelfSession((s) => layerFor(s, layerShelfId));
	const layerWithFilters = useMemo(
		() => (layerShelfId === null ? null : layerWithRoute(layer, route)),
		[layerShelfId, layer, route],
	);
	const shelfShown = useMemo(
		() =>
			openShelf.isSome
				? shownFromShelfFilter(openShelf.value.shelf.filter)
				: null,
		[openShelf],
	);
	const editingShelfId =
		editing &&
		shelfRouteShelfId !== null &&
		editingDraft !== null &&
		editingDraft.shelfId === shelfRouteShelfId
			? shelfRouteShelfId
			: null;
	const pageView = useMemo<ViewFilterState>(
		() => ({
			...NO_VIEW_FILTER_STATE,
			hideRead: pageHideRead,
			readState: pageReadState,
		}),
		[pageHideRead, pageReadState],
	);
	const writeRoute = useCallback(
		(next: BookRouteFilters, target: FilterTargetMode) => {
			if (target === "layer" && shelfRouteShelfId !== null)
				void navigate(shelfNavigation(shelfRouteShelfId, next));
			else void navigate(routeNavigation(next));
		},
		[navigate, shelfRouteShelfId],
	);
	const filterTarget = useFilterTarget({
		route,
		view: pageView,
		editingShelfId,
		editingDraft,
		editingShown: shelfShown,
		layerShelfId,
		layer: layerWithFilters,
		writeRoute,
	});
	const bookQuery =
		editing && editingDraft !== null
			? editingDraft.shown.query
			: layerShelfId === null
				? viewQuery
				: layer.query;
	const setBookQuery = (text: string) => {
		if (editing && shelfRouteShelfId !== null) {
			const draft = useShelfSession.getState().editingDraft;
			if (draft !== null && draft.shelfId === shelfRouteShelfId)
				setEditingShelfShown(shelfRouteShelfId, {
					...draft.shown,
					query: text,
				});
		} else if (layerShelfId === null) setViewQuery(text);
		else setShelfLayer(layerShelfId, { ...layer, query: text });
	};
	const listTerm = useListSearch((s) => (section ? s.terms[section] : ""));
	const setListTerm = useListSearch((s) => s.setTerm);
	const value = section ? listTerm : bookQuery;

	const actions = useLibraryActions();
	const ready = useLibraryReady();
	const authors = useAuthors();
	const series = useSeriesList();
	const tags = useTags();
	const publishers = usePublishers();
	const names = useMemo<LocationNames>(
		() => ({ authors, series, tags, publishers }),
		[authors, series, tags, publishers],
	);

	const viewTags = useViewTags((s) => s.tags);
	const [open, setOpen] = useState(false);
	const [highlight, setHighlight] = useState<number | null>(null);
	const activeExpression = filterTarget.expression;

	const suggestionGroups = useMemo<SuggestionGroup[]>(
		() =>
			open
				? searchSuggestions(
						value,
						route,
						names,
						onLibrary ? viewTags : [],
						activeExpression,
					)
				: [],
		[open, value, route, names, onLibrary, viewTags, activeExpression],
	);
	const flat = suggestionGroups.flatMap((group) => group.items);

	const closeSuggestions = useCallback(() => {
		setOpen(false);
		setHighlight(null);
	}, []);

	const choose = (suggestion: Suggestion) => {
		if (section) setListTerm(section, "");
		const destination = suggestion.destination;
		if (editing && shelfRouteShelfId !== null) {
			if (editingShelfId !== null)
				filterTarget.applyExpression(
					addSuggestionToExpression(filterTarget.expression, destination),
					{ clearQuery: true },
				);
			closeSuggestions();
			return;
		}
		setBookQuery("");
		closeSuggestions();
		filterTarget.applyExpression(
			addSuggestionToExpression(filterTarget.expression, destination),
		);
	};

	let index = 0;
	const groups = suggestionGroups.map((group) => ({
		heading: group.heading,
		rows: group.items.map((suggestion) => {
			const position = index++;
			return {
				id: rowId(position),
				suggestion,
				highlighted: position === highlight,
				onChoose: () => choose(suggestion),
			};
		}),
	}));

	const onChange = (event: ChangeEvent<HTMLInputElement>) => {
		const text = event.currentTarget.value;
		if (section) setListTerm(section, text);
		else {
			setBookQuery(text);
			if (!onLibrary) void navigate({ to: "/", search: route });
		}
		setOpen(true);
		setHighlight(null);
	};

	const onFocus = () => {
		setOpen(true);
		if (!ready) return;
		if (tags === null) void actions.loadTags();
		if (publishers === null) void actions.loadPublishers();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (flat.length === 0) return;
		const step = (by: 1 | -1) => {
			event.preventDefault();
			setHighlight((current) => {
				if (current === null) return by > 0 ? 0 : flat.length - 1;
				const next = current + by;
				return next < 0 || next >= flat.length ? null : next;
			});
		};
		switch (event.key) {
			case "ArrowDown":
				step(1);
				break;
			case "ArrowUp":
				step(-1);
				break;
			case "Enter": {
				const chosen = highlight === null ? undefined : flat[highlight];
				if (chosen === undefined) {
					closeSuggestions();
					return;
				}
				event.preventDefault();
				choose(chosen);
				break;
			}
			case "Escape":
				event.preventDefault();
				closeSuggestions();
				break;
		}
	};

	return {
		inputRef: librarySearchInput,
		value,
		groups,
		activeId: highlight === null ? undefined : rowId(highlight),
		listId: LIST_ID,
		onChange,
		onFocus,
		onBlur: closeSuggestions,
		onKeyDown,
		clear: () => {
			if (section) setListTerm(section, "");
			else setBookQuery("");
			setHighlight(null);
		},
	};
};
