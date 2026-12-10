import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
	type ChangeEvent,
	type KeyboardEvent,
	useCallback,
	useMemo,
	useState,
} from "react";
import {
	goTo,
	type LocationNames,
	locationTokens,
	type Suggestion,
	type SuggestionGroup,
	searchSuggestions,
} from "@/lib/navigation/location";
import { routeFiltersFromSearch } from "@/lib/shelves";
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

/** A filter on the page, shown as a chip after the find field. */
export interface LibraryFilterChip {
	key: string;
	/** What it filters by, e.g. "Tag". */
	scope: string;
	/** Its value, e.g. "Fantasy". */
	text: string;
	/** Read aloud, e.g. "Tag is Fantasy". */
	label: string;
	onRemove: () => void;
}

export interface LibrarySearchModel {
	inputRef: typeof librarySearchInput;
	value: string;
	/** Filters the page shows; the place itself is the page's title. */
	filters: LibraryFilterChip[];
	groups: LibrarySearchGroup[];
	/** The highlighted suggestion's DOM id, for aria-activedescendant. */
	activeId: string | undefined;
	listId: string;
	onChange: (event: ChangeEvent<HTMLInputElement>) => void;
	onFocus: () => void;
	onBlur: () => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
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
	const onLibrary = location.pathname === "/";
	const route = useMemo(
		() => (onLibrary ? routeFiltersFromSearch(location.search) : {}),
		[onLibrary, location.search],
	);

	const bookQuery = useLibraryView((s) => s.query);
	const setBookQuery = useLibraryView((s) => s.setQuery);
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

	const suggestionGroups = useMemo<SuggestionGroup[]>(
		() =>
			open
				? searchSuggestions(value, route, names, onLibrary ? viewTags : [])
				: [],
		[open, value, route, names, onLibrary, viewTags],
	);
	const flat = suggestionGroups.flatMap((group) => group.items);

	const choose = useCallback(
		(suggestion: Suggestion) => {
			if (section) setListTerm(section, "");
			setBookQuery("");
			setOpen(false);
			setHighlight(null);
			void navigate({ to: "/", search: goTo(route, suggestion.destination) });
		},
		[section, setListTerm, setBookQuery, navigate, route],
	);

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

	const filters: LibraryFilterChip[] = onLibrary
		? locationTokens(route, names)
				.filter((token) => token.kind === "filter")
				.map((token) => ({
					key: token.label,
					scope: token.scope ?? "",
					text: token.text,
					label: token.label,
					onRemove: () => void navigate({ to: "/", search: token.without }),
				}))
		: [];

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
					setOpen(false);
					return;
				}
				event.preventDefault();
				choose(chosen);
				break;
			}
			case "Escape":
				event.preventDefault();
				setOpen(false);
				setHighlight(null);
				break;
		}
	};

	return {
		inputRef: librarySearchInput,
		value,
		filters,
		groups,
		activeId: highlight === null ? undefined : rowId(highlight),
		listId: LIST_ID,
		onChange,
		onFocus,
		onBlur: () => {
			setOpen(false);
			setHighlight(null);
		},
		onKeyDown,
	};
};
