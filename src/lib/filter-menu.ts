import type { LibraryBookFacets } from "@/bindings";
import {
	FILTER_FIELD,
	FILTER_FIELDS,
	type FilterCatalog,
	type FilterChipModel,
	type FilterField,
	type FilterOptionEntry,
	type FilterState,
	type FilterValue,
	fieldLabel,
	isListField,
	isNoValue,
	type ListField,
	listFilter,
	listNames,
	NO_VALUE,
	NO_VALUE_LABEL,
	type Polarity,
	SEQUENCE_LABELS,
	SEQUENCE_VALUES,
	STATUS_VALUES,
	valueOn,
} from "@/lib/filter-conditions";
import type { FilterExpression, FilterItem } from "@/lib/filter-expression";
import { knownFilterValueName } from "@/lib/filter-values";
import { languageNameForCode } from "@/lib/languages";
import { matchRank } from "@/lib/suggestions";

/**
 * The Filter menu and a chip's value picker, as plain lists: what to show
 * for what has been typed, in which order.
 */

export interface FilterMenuRow {
	/** Stable across renders, e.g. "field:tags" or "tags:12". */
	key: string;
	kind: "field" | "value" | "group" | "source";
	field: FilterField;
	/** The value a value row adds; none on a field row. */
	value?: FilterValue;
	fieldLabel: string;
	/** A field row's own name; a value row's value, e.g. "Fantasy". */
	label: string;
	/** A group row's subtle second line. */
	description?: string;
	/** A value row's value is already on. */
	on: boolean;
}

/**
 * A click that adds a value and keeps the menu open for more: ⌘-click on
 * the Mac, Ctrl-click elsewhere, as a click adds a book to a selection.
 */
export const addsMore = (
	click: { metaKey: boolean; ctrlKey: boolean },
	isMac: boolean,
): boolean => (isMac ? click.metaKey : click.ctrlKey);

/** Value rows per field while typing: enough to choose from, few to scan. */
export const VALUES_PER_FIELD = 4;
/** Value rows in all while typing. */
const MAX_VALUE_ROWS = 24;

const fieldRow = (field: FilterField): FilterMenuRow => ({
	key: `field:${field}`,
	kind: "field",
	field,
	fieldLabel: fieldLabel(field),
	label: fieldLabel(field),
	on: false,
});

/**
 * The Filter menu's rows. Empty, it lists the fields to drill into.
 * Typed into, it finds fields and values together, read as paths:
 * "Tag ›" for the field, "Tag › Fantasy" for a value. Fields come first,
 * then values, best match first, a few of each field. Values already on
 * are left out, and so are a shelf's own under its layer: choosing one
 * adds it. One added with ⌘ stays, ticked, so the rows hold still.
 */
export const filterMenuRows = (
	query: string,
	catalog: FilterCatalog,
	fields: readonly FilterField[],
	state: FilterState,
	{
		rules = null,
		kept = [],
	}: {
		/** A shelf's own rules, under a layer: their values aren't offered. */
		rules?: FilterState | null;
		/** Rows added with ⌘ while the menu is open: they stay, ticked. */
		kept?: readonly string[];
	} = {},
): FilterMenuRow[] => {
	const needle = query.trim().toLowerCase();
	if (needle.length === 0) return fields.map(fieldRow);
	const fieldRows = fields
		.map((field) => ({ field, score: matchRank(fieldLabel(field), needle) }))
		.filter(
			(entry): entry is { field: FilterField; score: number } =>
				entry.score !== undefined,
		)
		.sort((a, b) => a.score - b.score)
		.map(({ field }) => fieldRow(field));
	const valueRows = fields
		.flatMap((field, fieldIndex) => {
			const matches: {
				row: FilterMenuRow;
				score: number;
				fieldIndex: number;
			}[] = [];
			for (const entry of catalog[field]) {
				const score = matchRank(entry.label, needle);
				const key = `${field}:${entry.value}`;
				const on = valueOn(state, field, entry.value);
				if (
					score === undefined ||
					(on && !kept.includes(key)) ||
					(rules !== null && !on && valueOn(rules, field, entry.value))
				)
					continue;
				matches.push({
					row: {
						key,
						kind: "value",
						field,
						value: entry.value,
						fieldLabel: fieldLabel(field),
						label: entry.label,
						on,
					},
					score,
					fieldIndex,
				});
			}
			return matches
				.sort(
					(a, b) =>
						a.score - b.score ||
						a.row.label.length - b.row.label.length ||
						a.row.label.localeCompare(b.row.label),
				)
				.slice(0, VALUES_PER_FIELD);
		})
		.sort((a, b) => a.score - b.score || a.fieldIndex - b.fieldIndex)
		.slice(0, MAX_VALUE_ROWS)
		.map(({ row }) => row);
	return [...fieldRows, ...valueRows];
};

const ADD_GROUP_ROW: FilterMenuRow = {
	key: "action:add-group",
	kind: "group",
	field: FILTER_FIELD.tags,
	fieldLabel: "",
	label: "Add filter group",
	on: false,
};

const ADD_GROUP_TERMS = ["group"] as const;
const SOURCE_TERMS = [
	"source",
	"hardcover",
	"link",
	"linked",
	"connect",
	"feed",
] as const;

const sourceRow = (label: string): FilterMenuRow => ({
	key: "action:add-source",
	kind: "source",
	field: FILTER_FIELD.tags,
	fieldLabel: "",
	label,
	on: false,
});

const actionMatches = (
	needle: string,
	label: string,
	terms: readonly string[],
): boolean =>
	[label.replace(/…$/, ""), ...terms].some(
		(term) => matchRank(term, needle) !== undefined,
	);

const isActionRow = (row: FilterMenuRow | undefined): boolean =>
	row?.kind === "group" || row?.kind === "source";

/** The first action row after filter rows, which a divider sets apart. */
export const startsActions = (
	rows: readonly FilterMenuRow[],
	index: number,
): boolean =>
	index > 0 && isActionRow(rows[index]) && !isActionRow(rows[index - 1]);

/**
 * The Filter menu's actions, after its filter rows: Add filter group, and
 * Add source… (or "Connect Hardcover…") on a shelf. Typed into, each is
 * found like any other row, by its name or what it reaches: "hard" finds
 * Add source….
 */
export const filterMenuActionRows = (
	query: string,
	sourceLabel?: string,
): FilterMenuRow[] => {
	const needle = query.trim().toLowerCase();
	const actions: { row: FilterMenuRow; terms: readonly string[] }[] = [
		{ row: ADD_GROUP_ROW, terms: ADD_GROUP_TERMS },
		...(sourceLabel === undefined
			? []
			: [{ row: sourceRow(sourceLabel), terms: SOURCE_TERMS }]),
	];
	return actions
		.filter(
			({ row, terms }) =>
				needle.length === 0 || actionMatches(needle, row.label, terms),
		)
		.map(({ row }) => row);
};

/**
 * The catalog type-to-filter finds values in: each value field's values
 * among the books in view that match what is typed, as found on the
 * server, with status and place in series' own choices.
 */
export const foundCatalog = (
	catalog: FilterCatalog,
	found: Partial<Record<ListField, readonly FilterOptionEntry[]>>,
): FilterCatalog => ({
	...catalog,
	authors: found.authors ?? [],
	series: found.series ?? [],
	tags: found.tags ?? [],
	publishers: found.publishers ?? [],
	languages: found.languages ?? [],
	formats: found.formats ?? [],
});

export interface PickerRow {
	key: string;
	value: FilterValue;
	label: string;
	ticked: boolean;
}

export interface PickerRows {
	/** Values ticked when the picker opened, first. */
	pinned: PickerRow[];
	/** Every other value, after a divider. */
	rest: PickerRow[];
	/** More values match than are shown: typing narrows them. */
	more: boolean;
}

/** Values shown below the ticked ones before typing narrows them. */
export const PICKER_LIMIT = 200;

/**
 * A field's values for its picker: the ones ticked as it opened first,
 * then a divider, then the rest, in the library's order or best match
 * first once typed into. The order is taken from `pinned`, not from what
 * is ticked now, so a row never moves under the pointer while ticking.
 * Ticked values show whether or not `entries` holds them.
 */
export const pickerRows = ({
	field,
	polarity,
	entries,
	catalog,
	state,
	rules = null,
	query,
	pinned,
	searched = false,
	more = false,
	tickedValues,
}: {
	field: FilterField;
	polarity: Polarity;
	/** The values to list: those among the books in view. */
	entries: readonly FilterOptionEntry[];
	/** Names the ticked values `entries` doesn't hold. */
	catalog: FilterCatalog;
	state: FilterState;
	/** A shelf's own rules, under a layer: their values aren't offered. */
	rules?: FilterState | null;
	query: string;
	pinned: readonly FilterValue[];
	/** `entries` were found for `query` already: kept as they are. */
	searched?: boolean;
	/** More values match than `entries` holds. */
	more?: boolean;
	/** Tick these values instead of the flat state's (a grouped condition). */
	tickedValues?: readonly FilterValue[];
}): PickerRows => {
	const needle = query.trim().toLowerCase();
	const row = (value: FilterValue, label: string): PickerRow => ({
		key: `${field}:${value}`,
		value,
		label,
		ticked:
			tickedValues === undefined
				? valueOn(state, field, value, polarity)
				: tickedValues.includes(value),
	});
	const labelOf = (value: FilterValue) =>
		(
			entries.find((entry) => entry.value === value) ??
			catalog[field].find((entry) => entry.value === value)
		)?.label ?? String(value);
	const pinnedRows = pinned
		.map((value) => row(value, labelOf(value)))
		.filter(
			(entry) =>
				needle.length === 0 || matchRank(entry.label, needle) !== undefined,
		);
	const others = entries.filter(
		(entry) =>
			!pinned.includes(entry.value) &&
			!(
				rules !== null &&
				valueOn(rules, field, entry.value, polarity) &&
				!valueOn(state, field, entry.value, polarity)
			),
	);
	const matching =
		needle.length === 0 || searched
			? others
			: others
					.map((entry) => ({ entry, score: matchRank(entry.label, needle) }))
					.filter(
						(
							match,
						): match is { entry: (typeof others)[number]; score: number } =>
							match.score !== undefined,
					)
					.sort(
						(a, b) =>
							a.score - b.score ||
							a.entry.label.length - b.entry.label.length ||
							a.entry.label.localeCompare(b.entry.label),
					)
					.map(({ entry }) => entry);
	return {
		pinned: pinnedRows,
		rest: matching
			.slice(0, PICKER_LIMIT)
			.map((entry) => row(entry.value, entry.label)),
		more: more || matching.length > PICKER_LIMIT,
	};
};

/**
 * Values in `rows` between `anchor` and `target` (inclusive) whose ticked
 * state differs from `ticked`, for Shift-click range selection. Returns
 * `null` when either endpoint is no longer in the visible list.
 */
export const rangeToggleValues = (
	rows: readonly PickerRow[],
	anchor: FilterValue,
	target: FilterValue,
	ticked: boolean,
): FilterValue[] | null => {
	const anchorIndex = rows.findIndex((row) => row.value === anchor);
	const targetIndex = rows.findIndex((row) => row.value === target);
	if (anchorIndex === -1 || targetIndex === -1) return null;
	const start = Math.min(anchorIndex, targetIndex);
	const end = Math.max(anchorIndex, targetIndex);
	return rows
		.slice(start, end + 1)
		.filter((row) => row.ticked !== ticked)
		.map((row) => row.value);
};

export interface RangeAnchor {
	readonly value: FilterValue;
	readonly ticked: boolean;
}

/**
 * A Shift-click from `anchor` to `target`: the range takes the target row's
 * opposite state (ticking when the target is unticked, unticking when it is
 * ticked), and the target becomes the anchor at that state.
 */
export const shiftToggleRange = (
	rows: readonly PickerRow[],
	anchor: RangeAnchor,
	target: FilterValue,
): { readonly values: FilterValue[]; readonly anchor: RangeAnchor } | null => {
	const targetRow = rows.find((row) => row.value === target);
	const ticked = targetRow !== undefined ? !targetRow.ticked : anchor.ticked;
	const values = rangeToggleValues(rows, anchor.value, target, ticked);
	return values === null ? null : { values, anchor: { value: target, ticked } };
};

/** Words a default shelf name holds before it reads as a list. */
const NAME_PARTS = 3;

/** A shelf name's words for None kept, and for None left out. */
const NO_VALUE_NAMES: Record<ListField, { kept: string; left: string }> = {
	authors: { kept: "no author", left: "with an author" },
	series: { kept: "no series", left: "in a series" },
	tags: { kept: "no tags", left: "tagged" },
	publishers: { kept: "no publisher", left: "with a publisher" },
	languages: { kept: "no language", left: "with a language" },
	formats: { kept: "no files", left: "with files" },
};

/** A chip's values by name, less None, as one phrase; none if only None. */
const namesBesidesNone = (chip: FilterChipModel): string | null => {
	const names = chip.names.filter(
		(_, index) => !isNoValue(chip.values[index] ?? ""),
	);
	return names.length === 0
		? null
		: names.length === 1 && chip.values.length === 1
			? chip.valueLabel
			: listNames(names);
};

/**
 * A new shelf's name, from its chips: the values that keep books, as
 * "Fantasy and French", then the left-out ones, as "not Romance". None
 * reads as what it means: "Fantasy or no series", "in a series". A search
 * comes first, in quotes. Editable: it is only the starting point.
 */
export const shelfNameFromChips = (
	chips: readonly FilterChipModel[],
	query: string,
): string => {
	const noneOf = (chip: FilterChipModel) =>
		isListField(chip.field) && chip.values.some(isNoValue)
			? NO_VALUE_NAMES[chip.field]
			: null;
	// What None keeps reads best after the values: "Fantasy and no series".
	const onlyNone = (chip: FilterChipModel) => chip.values.every(isNoValue);
	const kept = chips
		.filter((chip) => chip.polarity === "include")
		.sort((a, b) => Number(onlyNone(a)) - Number(onlyNone(b)))
		.map((chip) => {
			const none = noneOf(chip);
			const names = namesBesidesNone(chip) ?? "";
			return none === null
				? names
				: names === ""
					? none.kept
					: `${names} or ${none.kept}`;
		});
	const left = chips
		.filter((chip) => chip.polarity === "exclude")
		.flatMap((chip) => {
			const none = noneOf(chip);
			const names = namesBesidesNone(chip);
			return [
				...(none === null ? [] : [none.left]),
				...(names === null ? [] : [`not ${names}`]),
			];
		});
	const search = query.trim().length > 0 ? [`“${query.trim()}”`] : [];
	const parts = [...search, ...kept, ...left];
	if (parts.length === 0) return "";
	const name =
		parts.length > NAME_PARTS
			? `${parts.slice(0, NAME_PARTS).join(", ")} and more`
			: listNames(parts);
	return name.charAt(0).toUpperCase() + name.slice(1);
};

/** The library's lists a catalog names values from; null while not loaded. */
export interface CatalogSources {
	authors: readonly { id: string; name: string }[] | null;
	series: readonly { id: number; name: string }[] | null;
	tags: readonly { id: number; name: string }[] | null;
	publishers: readonly { id: number; name: string }[] | null;
	/** The place's books before any filter: whether there is a read column. */
	placeFacets: LibraryBookFacets | null;
}

/**
 * The names of the values that are on, for the chips and the rows ticked
 * in a picker, and the choices status and place in series offer. Which
 * values a field offers comes from the books in view (filter-values), not
 * from here. Status needs a read column.
 */
export const buildFilterCatalog = (
	sources: CatalogSources,
	state: FilterState,
	expression: FilterExpression | null = null,
): FilterCatalog => {
	const onValues = (field: ListField): FilterValue[] => {
		const list = listFilter(state, field);
		const values = [...list.included, ...list.excluded];
		const ruleValues = (items: readonly FilterItem[]) => {
			for (const item of items) {
				if (item.kind === "condition") {
					if (item.field === field) values.push(...item.values);
				} else {
					ruleValues(item.items);
				}
			}
		};
		if (expression !== null) ruleValues(expression.items);
		return values;
	};
	const named = <TId extends FilterValue>(
		field: ListField,
		list: readonly { id: TId; name: string }[] | null,
	): FilterOptionEntry[] => {
		const on = onValues(field);
		const byId = new Map<FilterValue, string>();
		for (const entry of list ?? []) {
			if (on.includes(entry.id)) byId.set(entry.id, entry.name);
		}
		for (const value of on) {
			if (isNoValue(value) || byId.has(value)) continue;
			const remembered = knownFilterValueName(field, value);
			if (remembered !== undefined) byId.set(value, remembered);
		}
		return [...byId.entries()].map(([value, label]) => ({ value, label }));
	};
	const coded = (
		field: "languages" | "formats",
		label: (value: string) => string,
	): FilterOptionEntry[] =>
		[...new Set(onValues(field).map(String))].map((value) => ({
			value,
			label: label(value),
		}));
	const withNone = (
		field: ListField,
		entries: FilterOptionEntry[],
	): FilterOptionEntry[] =>
		onValues(field).some(isNoValue)
			? [
					{ value: NO_VALUE, label: NO_VALUE_LABEL },
					...entries.filter((entry) => !isNoValue(entry.value)),
				]
			: entries;
	return {
		authors: withNone("authors", named("authors", sources.authors)),
		series: withNone("series", named("series", sources.series)),
		tags: withNone("tags", named("tags", sources.tags)),
		publishers: withNone("publishers", named("publishers", sources.publishers)),
		languages: withNone("languages", coded("languages", languageNameForCode)),
		formats: withNone(
			"formats",
			coded("formats", (value) => value.toUpperCase()),
		),
		status:
			sources.placeFacets?.has_read_column === false
				? []
				: STATUS_VALUES.map((value) => ({ value, label: value })),
		sequence: SEQUENCE_VALUES.map((value) => ({
			value,
			label: SEQUENCE_LABELS[value],
		})),
	};
};

/**
 * The fields the Filter menu offers: the value fields with values among
 * the books in view (`valueFields`, none while unknown), then status when
 * the library has a read column and place in series, which a series' own
 * page leaves out unless it is on.
 */
export const menuFields = (
	valueFields: readonly ListField[] | null,
	catalog: FilterCatalog,
	state: FilterState,
	seriesPage: boolean,
	expression: FilterExpression | null = null,
): FilterField[] => {
	const inExpression = (field: FilterField): boolean =>
		expression?.items.some(
			(item) =>
				(item.kind === "condition" && item.field === field) ||
				(item.kind === "group" &&
					item.items.some(
						(child) => child.kind === "condition" && child.field === field,
					)),
		) ?? false;
	return FILTER_FIELDS.filter((field) =>
		isListField(field)
			? (valueFields ?? []).includes(field)
			: catalog[field].length > 0 &&
				!(
					seriesPage &&
					field === FILTER_FIELD.sequence &&
					state.view.sequence === null &&
					!inExpression(field)
				),
	);
};
