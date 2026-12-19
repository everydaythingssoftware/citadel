import { type KeyboardEvent, useId, useMemo, useState } from "react";
import {
	FILTER_FIELD,
	type FilterField,
	type FilterOptionEntry,
	isListField,
	type ListField,
	listFilter,
} from "@/lib/filter-conditions";
import { filterPickPath } from "@/lib/filter-groups";
import {
	type FilterMenuRow,
	filterMenuRows,
	foundCatalog,
	VALUES_PER_FIELD,
} from "@/lib/filter-menu";
import {
	optionEntries,
	SEARCH_DELAY_MS,
	serverSearch,
} from "@/lib/filter-values";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { useLatestAnswer } from "@/lib/hooks/use-latest-answer";

const ADD_GROUP_ROW: FilterMenuRow = {
	key: "action:add-group",
	kind: "group",
	field: FILTER_FIELD.tags,
	fieldLabel: "",
	label: "Add filter group",
	on: false,
};

export interface FilterSourceAction {
	/** "Add source…", or "Connect Hardcover…" when there is no key yet. */
	label: string;
	hasKey: boolean;
	onChoose: () => void;
}

const sourceRow = (label: string): FilterMenuRow => ({
	key: "action:add-source",
	kind: "source",
	field: FILTER_FIELD.tags,
	fieldLabel: "",
	label,
	on: false,
});

export interface FilterMenuModel {
	query: string;
	setQuery: (query: string) => void;
	/** The field drilled into, whose values the menu lists; else none. */
	field: FilterField | null;
	rows: FilterMenuRow[];
	highlighted: number;
	setHighlighted: (index: number) => void;
	rowId: (index: number) => string;
	listId: string;
	/**
	 * A field row drills in; a value row adds its chip and closes, or with
	 * `more` (⌘-click, Ctrl-click off the Mac) stays open for more.
	 */
	choose: (row: FilterMenuRow, more?: boolean) => void;
	/** Back from a field to every field. */
	back: () => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * The Filter menu's own state: what is typed, the row the keyboard is on,
 * and the field drilled into. Opened afresh each time (mounted with it).
 * Typing searches every field it offers on the server at once; until
 * their answers come, the last ones narrow here.
 */
export const useFilterMenu = (
	filters: BookFilters,
	/** Closes the menu once a value is added. */
	close: () => void,
	initialField: FilterField | null = null,
	sourceAction?: FilterSourceAction,
): FilterMenuModel => {
	const [query, setQueryState] = useState("");
	const [field, setField] = useState<FilterField | null>(initialField);
	const [highlighted, setHighlighted] = useState(0);
	// Values added with ⌘ stay listed, ticked, so nothing moves.
	const [kept, setKept] = useState<readonly string[]>([]);
	const listId = useId();
	// The books in view as the menu opened: values added while it is open
	// don't change what it lists under the pointer.
	const [values] = useState(() => filters.values);
	const { state } = filters;
	const typed = query.trim();
	const listFields = filters.fields.filter(isListField);
	const searchKey =
		field === null && typed.length > 0
			? JSON.stringify([values.key, listFields, typed])
			: null;
	const at = filterPickPath(filters.expression, filters.menuGroup);
	const atKey = at === null ? null : JSON.stringify(at);
	const answer = useLatestAnswer(
		searchKey === null ? null : JSON.stringify([searchKey, atKey]),
		async () => {
			const pages = await Promise.all(
				listFields.map(async (listField) => {
					const search = serverSearch(typed);
					// Room for the values already on, which the rows leave out.
					const on = listFilter(state, listField).included.length;
					const page = await values.list(
						listField,
						search,
						VALUES_PER_FIELD + on + 1,
						at,
					);
					return [
						listField,
						optionEntries(listField, page, values.place, search),
					];
				}),
			);
			return Object.fromEntries(pages) as Partial<
				Record<ListField, readonly FilterOptionEntry[]>
			>;
		},
		SEARCH_DELAY_MS,
	);
	const found = answer?.value;
	const baseRows = useMemo(
		() =>
			field === null
				? filterMenuRows(
						query,
						foundCatalog(filters.catalog, found ?? {}),
						filters.fields,
						state,
						{ rules: filters.rules, kept },
					)
				: [],
		[
			field,
			query,
			found,
			filters.catalog,
			filters.fields,
			state,
			filters.rules,
			kept,
		],
	);
	const rows = useMemo(
		() =>
			field !== null
				? []
				: query.trim().length > 0 && baseRows.length === 0
					? []
					: [
							...baseRows,
							ADD_GROUP_ROW,
							...(sourceAction === undefined
								? []
								: [sourceRow(sourceAction.label)]),
						],
		[field, query, baseRows, sourceAction],
	);
	const setQuery = (next: string) => {
		setQueryState(next);
		setHighlighted(0);
	};
	const choose = (row: FilterMenuRow, more = false) => {
		if (row.kind === "field") {
			setField(row.field);
			setQuery("");
			return;
		}
		if (row.kind === "group") {
			filters.addGroup();
			setQuery("");
			setHighlighted(0);
			return;
		}
		if (row.kind === "source") {
			sourceAction?.onChoose();
			return;
		}
		if (row.value === undefined) return;
		filters.pick(row.field, row.value);
		if (!more) {
			close();
			return;
		}
		setKept((current) =>
			current.includes(row.key) ? current : [...current, row.key],
		);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (rows.length === 0) return;
		switch (event.key) {
			case "ArrowDown":
				event.preventDefault();
				setHighlighted((index) => (index + 1) % rows.length);
				break;
			case "ArrowUp":
				event.preventDefault();
				setHighlighted((index) => (index - 1 + rows.length) % rows.length);
				break;
			case "Enter": {
				const row = rows[highlighted];
				if (row === undefined) return;
				event.preventDefault();
				choose(row);
				break;
			}
		}
	};
	return {
		query,
		setQuery,
		field,
		rows,
		highlighted,
		setHighlighted,
		rowId: (index) => `${listId}-${index}`,
		listId,
		choose,
		back: () => {
			setField(null);
			setQuery("");
		},
		onKeyDown,
	};
};
