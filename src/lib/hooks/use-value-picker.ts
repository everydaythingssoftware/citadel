import type { FilterPath } from "@/lib/filter-expression";
import {
	type KeyboardEvent,
	useCallback,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	chipValues,
	type FilterField,
	type FilterValue,
	fieldLabel,
	isListField,
	type Polarity,
	POLARITY,
} from "@/lib/filter-conditions";
import { conditionAtPath, expressionConditionPath } from "@/lib/filter-groups";
import {
	PICKER_LIMIT,
	type PickerRow,
	type PickerRows,
	pickerRows,
	type RangeAnchor,
	shiftToggleRange,
} from "@/lib/filter-menu";
import {
	optionEntries,
	pickerAnswerKey,
	pickerScope,
	SEARCH_DELAY_MS,
	serverSearch,
} from "@/lib/filter-values";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { useLatestAnswer } from "@/lib/hooks/use-latest-answer";

export interface ValuePickerModel {
	/** Names the list, e.g. "Tag". */
	label: string;
	/** One choice (status, place in series): rows are radios, not ticks. */
	single: boolean;
	query: string;
	setQuery: (query: string) => void;
	rows: PickerRows;
	/** The field's values are still coming from the server. */
	loading: boolean;
	/** Every row, pinned then the rest, as the arrow keys walk them. */
	flat: PickerRow[];
	highlighted: number | null;
	setHighlighted: (index: number | null) => void;
	/** The DOM id of a row, for aria-activedescendant. */
	rowId: (index: number) => string;
	listId: string;
	toggle: (value: FilterValue, shiftKey?: boolean) => void;
	/** Arrows move through the rows; Return ticks the highlighted one. */
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * A field's value picker, as a chip's value and the Filter menu open it.
 * It lists the values among the books in view, searched on the server as
 * typed; until the answer comes, the last list narrows here at once. The
 * values ticked as it opens stay first, listed or not, so nothing moves
 * under the pointer while more are ticked; it stays open until dismissed.
 */
export const useValuePicker = (
	filters: BookFilters,
	field: FilterField,
	polarity: Polarity = POLARITY.include,
	/** The grouped condition being edited, if any. */
	path?: FilterPath,
	/** Where value lists scope their query in `query.rules`, if anywhere. */
	at: FilterPath | null = path ?? null,
): ValuePickerModel => {
	const initialCondition =
		path === undefined ? null : conditionAtPath(filters.expression, path);
	const targetPath =
		path ??
		(filters.grouped
			? (expressionConditionPath(
					filters.expression,
					field,
					polarity,
					filters.menuGroup,
				) ?? undefined)
			: undefined);
	const targetCondition =
		targetPath === undefined
			? null
			: conditionAtPath(filters.expression, targetPath);
	const groupedValues =
		path !== undefined || filters.grouped
			? ((initialCondition ?? targetCondition)?.values ?? [])
			: null;
	const [pinned] = useState<FilterValue[]>(() => {
		if (groupedValues !== null) return [...groupedValues];
		return isListField(field) ? chipValues(filters.state, field, polarity) : [];
	});
	const [query, setQueryState] = useState("");
	const [highlighted, setHighlighted] = useState<number | null>(null);
	const listId = useId();
	// The books in view as the picker opened: ticking a value narrows the
	// page, but the list holds still under the pointer until it closes.
	const [values] = useState(() => filters.values);
	// The scope path is frozen for the lifetime of this open picker: ticking
	// a value inside a group changes the expression's next path, but must
	// not key or scope a fresh listFilterValues request.
	const [scope] = useState(() => pickerScope(at));
	const listField = isListField(field) ? field : null;
	const search = listField === null ? null : serverSearch(query);
	const key =
		listField === null
			? null
			: pickerAnswerKey(values.key, field, search, scope);
	const answer = useLatestAnswer(
		key,
		async () => {
			if (listField === null) return null;
			const page = await values.list(listField, search, PICKER_LIMIT, scope.at);
			return {
				entries: optionEntries(listField, page, values.place, search),
				more: page.more,
			};
		},
		search === null ? 0 : SEARCH_DELAY_MS,
	);
	const groupedCondition =
		path === undefined
			? filters.grouped
				? targetCondition
				: null
			: conditionAtPath(filters.expression, path);
	const rows = useMemo(() => {
		const listed = answer?.value ?? null;
		return pickerRows({
			field,
			polarity,
			entries:
				listField === null ? filters.catalog[field] : (listed?.entries ?? []),
			catalog: filters.catalog,
			state: filters.state,
			rules: filters.rules,
			query,
			pinned,
			searched: answer?.key === key && search !== null,
			more: listed?.more ?? false,
			...(groupedCondition === null
				? {}
				: { tickedValues: groupedCondition.values }),
		});
	}, [
		answer,
		key,
		search,
		listField,
		field,
		polarity,
		filters.catalog,
		filters.state,
		filters.rules,
		query,
		pinned,
		groupedCondition,
	]);
	const flat = useMemo(() => [...rows.pinned, ...rows.rest], [rows]);
	const loading = listField !== null && (answer === null || answer.key !== key);
	const single = !isListField(field);
	const anchorRef = useRef<RangeAnchor | null>(null);
	const toggle = useCallback(
		(value: FilterValue, shiftKey = false) => {
			const row = flat.find((entry) => entry.value === value);
			const target = path ? { path } : undefined;
			if (shiftKey && !single && anchorRef.current !== null) {
				const range = shiftToggleRange(flat, anchorRef.current, value);
				if (range !== null) {
					if (range.values.length > 0) {
						filters.pickMany(field, range.values, polarity, target);
					}
					anchorRef.current = range.anchor;
					return;
				}
			}
			if (row !== undefined) {
				anchorRef.current = { value, ticked: !row.ticked };
			}
			filters.pick(field, value, polarity, target);
		},
		[flat, single, filters, field, polarity, path],
	);
	const setQuery = (next: string) => {
		setQueryState(next);
		setHighlighted(next.trim().length > 0 ? 0 : null);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const step = (by: 1 | -1) => {
			event.preventDefault();
			if (flat.length === 0) return;
			setHighlighted((current) =>
				current === null
					? by > 0
						? 0
						: flat.length - 1
					: (current + by + flat.length) % flat.length,
			);
		};
		switch (event.key) {
			case "ArrowDown":
				step(1);
				break;
			case "ArrowUp":
				step(-1);
				break;
			case "Enter": {
				const row = highlighted === null ? undefined : flat[highlighted];
				if (row === undefined) return;
				event.preventDefault();
				toggle(row.value);
				break;
			}
		}
	};
	return {
		label: fieldLabel(field),
		single: !isListField(field),
		query,
		setQuery,
		rows,
		loading,
		flat,
		highlighted,
		setHighlighted,
		rowId: (index) => `${listId}-${index}`,
		listId,
		toggle,
		onKeyDown,
	};
};
