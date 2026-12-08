import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
	type ChangeEvent,
	type KeyboardEvent,
	useCallback,
	useMemo,
	useState,
} from "react";
import type { SearchFieldToken } from "@/components/ui/SearchField";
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
import {
	librarySearchInput,
	listSectionFor,
	useListSearch,
} from "@/stores/library-view/search";

const LIST_PLACEHOLDERS = {
	authors: "Search Authors",
	series: "Search Series",
	tags: "Search Tags",
	publishers: "Search Publishers",
} as const;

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
	placeholder: string;
	tokens: SearchFieldToken[];
	groups: LibrarySearchGroup[];
	/** The highlighted suggestion's DOM id, for aria-activedescendant. */
	activeId: string | undefined;
	listId: string;
	onChange: (event: ChangeEvent<HTMLInputElement>) => void;
	onFocus: () => void;
	onBlur: () => void;
	/** Focus entered or left the field as a whole (input and tokens). */
	onFocusWithin: (inside: boolean) => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

const LIST_ID = "library-search-suggestions";
const rowId = (index: number) => `${LIST_ID}-${index}`;

/**
 * The window's one search field. On the library it searches titles and
 * authors and holds the place and filters as tokens; on a list page it
 * narrows that list. Typing also offers places to go to and filters to add.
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

	const [open, setOpen] = useState(false);
	const [focused, setFocused] = useState(false);
	const [highlight, setHighlight] = useState<number | null>(null);

	const suggestionGroups = useMemo<SuggestionGroup[]>(
		() => (open ? searchSuggestions(value, route, names) : []),
		[open, value, route, names],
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

	const tokens: SearchFieldToken[] = onLibrary
		? locationTokens(route, names)
				// The title and Back already name the place: it joins the field
				// as the search's scope only while searching, as Finder's does.
				.filter((token) => token.kind !== "place" || focused || value !== "")
				.map((token) => ({
					label: token.label,
					scope: token.scope,
					text: token.text,
					title:
						token.kind === "place"
							? "Remove to search the whole library, keeping the filters"
							: undefined,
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
		placeholder: section ? LIST_PLACEHOLDERS[section] : "Search",
		tokens,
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
		onFocusWithin: setFocused,
	};
};
