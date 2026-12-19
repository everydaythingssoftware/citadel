import type { Meta, StoryObj } from "@storybook/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { LibraryBookFacets } from "@/bindings";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { FilterBarActions } from "@/components/molecules/FilterBarActions";
import { ClearFilters } from "@/components/molecules/FilterBarActionsView";
import { filterExpressionNodes } from "@/components/molecules/FilterExpressionItems";
import { ShelfBookChip } from "@/components/molecules/ShelfBookChip";
import { BulkBar as BulkBarComponent } from "@/components/organisms/BulkBar";
import { BulkEditDialog } from "@/components/organisms/BulkEditDialog";
import { FilterMenu } from "@/components/organisms/FilterMenu";
import { PullDownButton } from "@/components/ui";
import { formatChord } from "@/lib/app-shortcuts";
import { bulkItems } from "@/lib/bulk-actions";
import { bookMenuEntries } from "@/lib/book-menu";
import { NO_BULK_EDIT } from "@/lib/bulk-edit";
import type { ContextMenuEntry } from "@/lib/context-menu";
import {
	type FilterState,
	type FilterValue,
	LIST_FIELDS,
	type ListField,
	NO_VIEW_FILTER_STATE,
} from "@/lib/filter-conditions";
import {
	condition as makeCondition,
	expressionFromState,
	type FilterExpression,
	stateFromExpression,
} from "@/lib/filter-expression";
import { buildFilterCatalog } from "@/lib/filter-menu";
import {
	bookFilters,
	type FilterValueSource,
} from "@/lib/hooks/use-book-filters";
import type { BulkEditModel } from "@/lib/hooks/use-bulk-edit";
import type { ShelfMemberRows as MemberRows } from "@/lib/hooks/use-shelf-members";
import { chipDropKey } from "@/lib/shelf-drop";
import { MEMBER_CHIP } from "@/lib/shelf-member-chips";
import type { UndoEntry } from "@/lib/undo-history";
import { PlatformProvider } from "@/lib/platform/context";
import type { OperatingSystem } from "@/lib/platform/os";
import {
	desktopStoryPlatform,
	makeStoryBooks,
	storyLog,
} from "../pages/books-story-fixtures";
import pageStyles from "../pages/Books.module.css";
import booksHeaderStyles from "./BooksHeader.module.css";
import { ChipBar } from "./frame/PageHeader";
import headerStyles from "./frame/PageHeader.module.css";

const TAGS = [
	"Fantasy",
	"Fiction",
	"Science fiction",
	"Romance",
	"Mystery",
	"Historical fiction",
	"Classics",
	"Fantasy - Epic",
	"Fantasy - Urban",
	"Fairy tales",
	"Poetry",
	"Essays",
	"Biography",
	"History",
	"Philosophy",
	"Horror",
	"Thriller",
	"Young adult",
	"Short stories",
	"Graphic novels",
	"Travel",
	"Nature",
	"Cookbooks",
	"Art",
].map((name, index) => ({ id: index + 1, name }));

const AUTHORS = [
	"Ursula K. Le Guin",
	"N. K. Jemisin",
	"Terry Pratchett",
	"Jane Austen",
	"Fyodor Dostoevsky",
	"Octavia E. Butler",
	"Italo Calvino",
	"Susanna Clarke",
].map((name, index) => ({ id: `a${index + 1}`, name }));

const SERIES = [
	"Earthsea",
	"Discworld",
	"The Broken Earth",
	"Xenogenesis",
	"Fafhrd and the Gray Mouser",
].map((name, index) => ({ id: index + 1, name }));

const PUBLISHERS = [
	"Penguin Classics",
	"Tor Books",
	"Orbit",
	"Gallimard",
	"Faber & Faber",
].map((name, index) => ({ id: index + 1, name }));

/** The place's facets: only its languages and formats are read. */
const FACETS: LibraryBookFacets = {
	total: 1204,
	has_read_column: true,
	read: 0,
	unread: 0,
	first_in_series: 0,
	in_series: 0,
	standalone: 0,
	languages: ["eng", "fra", "deu", "ita"].map((value) => ({
		value,
		count: 0,
	})),
	formats: ["EPUB", "PDF", "MOBI", "AZW3"].map((value) => ({
		value,
		count: 0,
	})),
	tags: [],
	authors: [],
};

/** Every value of each field, as the story library's books hold them. */
const STORY_VALUES: Record<
	ListField,
	readonly { id: FilterValue; name: string }[]
> = {
	authors: AUTHORS,
	series: SERIES,
	tags: TAGS,
	publishers: PUBLISHERS,
	languages: ["eng", "fra", "deu", "ita"].map((id) => ({ id, name: id })),
	formats: ["EPUB", "PDF", "MOBI", "AZW3"].map((id) => ({ id, name: id })),
};

/** Fields where some of the story library's books have no value. */
const HAS_EMPTY: readonly ListField[] = ["series", "tags", "publishers"];

/** The values in view, found as the server finds them: by name, anywhere. */
const STORY_SOURCE: FilterValueSource = {
	key: "story",
	place: null,
	list: async (field, search, limit) => {
		const needle = search?.toLowerCase() ?? "";
		const found = STORY_VALUES[field].filter((entry) =>
			entry.name.toLowerCase().includes(needle),
		);
		return {
			values: found
				.slice(0, limit)
				.map((entry) => ({ value: entry.id, name: entry.name })),
			more: found.length > limit,
			has_empty: HAS_EMPTY.includes(field),
		};
	},
};

const ALL_BOOKS: FilterState = { route: {}, view: NO_VIEW_FILTER_STATE };

/** Fantasy or Science fiction, not Romance, in French. */
const SENTENCES: FilterState = {
	route: { tags: [1, 3], notTags: [4], anyOf: ["tags"] },
	view: { ...NO_VIEW_FILTER_STATE, languages: ["fra"] },
};

/** Six chips: more than one line holds at 900 wide. */
const SIX_CHIPS: FilterState = {
	route: {
		tags: [1, 3],
		notTags: [4],
		authors: ["a1"],
		publishers: [2],
		series: [1],
	},
	view: { ...NO_VIEW_FILTER_STATE, languages: ["fra"], formats: ["EPUB"] },
};

/** A shelf's temporary filter, laid over its rules: Unread. */
const LAYER: FilterState = {
	route: {},
	view: { ...NO_VIEW_FILTER_STATE, hideRead: true },
};

/** No series; no tags or Fantasy, which is any of. */
const NONE_CHIPS: FilterState = {
	route: { tags: [1], anyOf: ["tags"], empty: ["series", "tags"] },
	view: NO_VIEW_FILTER_STATE,
};

/** Two tags, all of them: the verb offers any of. */
const TWO_TAGS: FilterState = {
	route: { tags: [1, 8] },
	view: NO_VIEW_FILTER_STATE,
};

/** (Author is Ursula K. Le Guin or Tag is Fantasy) and Format is EPUB and Status is Unread. */
const GROUPS: FilterExpression = {
	match: "all",
	items: [
		{
			kind: "group",
			match: "any",
			items: [
				makeCondition("authors", "is", ["a1"]),
				makeCondition("tags", "is", [1]),
			],
		},
		makeCondition("formats", "is", ["EPUB"]),
		makeCondition("status", "is", ["Unread"]),
	],
};

/** The page's filters, kept in the story instead of the route and store. */
const useStoryFilters = (
	initial: FilterState,
	menuOpen: boolean,
	initialExpression: FilterExpression | null = null,
) => {
	const [state, setState] = useState(initial);
	const [expression, setExpression] = useState<FilterExpression | null>(
		initialExpression,
	);
	const [open, setOpen] = useState(menuOpen);
	const [menuGroup, setMenuGroup] = useState<number | null>(null);
	const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
	const currentExpression = expression ?? expressionFromState(state);
	const catalog = useMemo(
		() =>
			buildFilterCatalog(
				{
					authors: AUTHORS,
					series: SERIES,
					tags: TAGS,
					publishers: PUBLISHERS,
					placeFacets: FACETS,
				},
				state,
				currentExpression,
			),
		[state, currentExpression],
	);
	return bookFilters({
		state,
		expression: currentExpression,
		catalog,
		valueFields: LIST_FIELDS,
		seriesPage: false,
		apply: (next) => {
			setExpression(null);
			setState(next);
		},
		applyExpression: (next) => {
			const flat = stateFromExpression(next);
			if (flat !== null) {
				setExpression(null);
				setState(flat);
			} else {
				setExpression(next);
				setState({ route: {}, view: NO_VIEW_FILTER_STATE });
			}
		},
		menuOpen: open,
		setMenuOpen: setOpen,
		menuGroup,
		setMenuGroup,
		menuAnchor,
		setMenuAnchor,
		values: STORY_SOURCE,
	});
};

interface LookProps {
	os: OperatingSystem;
	/** A phone's width, touch-sized. */
	phone?: boolean;
	children: ReactNode;
}

/**
 * The page's look: the platform's frame, a window or a phone. Light and
 * dark come from Storybook's dark mode toggle, never forced here.
 */
const Look = ({ os, phone = false, children }: LookProps) => {
	useEffect(() => {
		const html = document.documentElement;
		html.dataset.platform = phone ? "ios" : os;
		html.dataset.runtime = phone ? "web" : "desktop";
		html.dataset.frame = os === "windows" && !phone ? "windows" : "mac";
	}, [os, phone]);
	return (
		<PlatformProvider value={desktopStoryPlatform(os)}>
			<div
				className={pageStyles.page}
				style={{
					position: "relative",
					width: phone ? 390 : "min(100%, 880px)",
					height: phone ? 760 : 520,
					margin: "0 auto",
					padding: phone ? "12px" : "16px 20px",
					boxSizing: "border-box",
					background: "var(--ctd-content-bg)",
					color: "var(--ctd-ink)",
					border: "1px solid var(--ctd-border)",
					borderRadius: 10,
					overflow: "hidden",
				}}
			>
				{children}
			</div>
		</PlatformProvider>
	);
};

interface BarProps {
	os: OperatingSystem;
	initial: FilterState;
	expression?: FilterExpression;
	menuOpen?: boolean;
	phone?: boolean;
	/**
	 * On a shelf: its rules stay out of sight until `editing` (Edit Shelf
	 * in its "…" menu); out of edit mode the chips are a temporary layer
	 * over it, and in edit mode its books added and left out show too.
	 */
	shelf?: { name: string; edited: boolean; editing: boolean };
	/** In edit mode: the books added and left out, or covers being dragged. */
	members?: MemberScene;
}

const MEMBER_SCENE = {
	both: "both",
	dragOver: "dragOver",
	placeholder: "placeholder",
} as const;

type MemberScene = (typeof MEMBER_SCENE)[keyof typeof MEMBER_SCENE];

/** The find row's Filter button and chip bar, as the books page lays them out. */
const Bar = ({
	os,
	initial,
	expression,
	menuOpen = false,
	phone = false,
	shelf,
	members = MEMBER_SCENE.both,
}: BarProps) => {
	const filters = useStoryFilters(initial, menuOpen, expression ?? null);
	const shelfMenu = (): ContextMenuEntry[] => [
		...(shelf?.editing
			? []
			: [
					{ id: "edit", label: "Edit Shelf", onSelect: storyLog("edit shelf") },
					{ type: "separator" as const, id: "edit-separator" },
				]),
		{ id: "rename", label: "Rename", onSelect: storyLog("rename") },
		{ id: "duplicate", label: "Duplicate…", onSelect: storyLog("duplicate") },
		{ type: "separator", id: "delete-separator" },
		{
			id: "delete",
			label: "Delete…",
			destructive: true,
			onSelect: storyLog("delete"),
		},
	];
	const mac = os === "macos";
	const barActions = (
		<FilterBarActions
			filtered={filters.filtered}
			onShelf={shelf?.editing ?? false}
			shelfOpen={shelf !== undefined}
			canRevert={shelf?.edited ?? false}
			onDone={storyLog("done")}
			onRevert={storyLog("revert")}
			onUpdate={storyLog("update shelf")}
			onSaveAsNew={storyLog("save as new shelf")}
			updateShortcut={{
				label: formatChord("mod+s", os),
				aria: mac ? "Meta+S" : "Control+S",
			}}
			saveAsNewShortcut={{
				label: formatChord("mod+shift+s", os),
				aria: mac ? "Meta+Shift+S" : "Control+Shift+S",
			}}
		/>
	);
	const clearShown = filters.filtered && !(shelf?.editing ?? false);
	const clearFilters = (
		<ClearFilters shown={clearShown} onClear={filters.clear} />
	);
	const memberChips = shelf?.editing ? (
		<StoryMemberChips
			rows={members === MEMBER_SCENE.placeholder ? NO_MEMBER_ROWS : MEMBER_ROWS}
			members={members}
			phone={phone}
		/>
	) : null;
	const filterGroup = (
		<div className={headerStyles.filter}>
			<FilterMenu
				filters={filters}
				count={filters.chips.length}
				phone={phone}
				applied={{
					title: shelf?.editing ? "Shelf rules" : "Applied filters",
					extra: memberChips === null ? [] : [memberChips],
				}}
				onClear={phone && clearShown ? filters.clear : undefined}
				onEditRules={
					shelf !== undefined && !shelf.editing
						? storyLog("edit shelf rules")
						: undefined
				}
			/>
			{!phone && clearFilters}
			{barActions}
		</div>
	);
	const chipNodes = [
		...filterExpressionNodes({ filters, phone }),
		...(memberChips === null ? [] : [<span key="members">{memberChips}</span>]),
	];
	const hasChips = chipNodes.length > 0;
	const chipBar = (
		<ChipBar
			preserveOrder={filters.grouped}
			pinnedChip={
				filters.grouped && filters.menuGroup !== null
					? `group:${filters.menuGroup}`
					: undefined
			}
			chips={chipNodes}
		/>
	);
	return (
		<div style={{ display: "grid", gap: 12 }}>
			{shelf !== undefined && (
				<div className={headerStyles.titleRow}>
					<h1
						className={headerStyles.macTitle}
						style={{ fontSize: "var(--ctd-text-display)", margin: 0 }}
					>
						{shelf.name}
					</h1>
					<div className={headerStyles.titleAccessory}>
						<PullDownButton
							bare
							chevron={false}
							label={<F7Ellipsis aria-hidden="true" width={16} height={16} />}
							accessibleLabel="Shelf actions"
							tooltip="Shelf actions"
							menuLabel="Shelf actions"
							className={booksHeaderStyles.shelfMenu}
							items={shelfMenu}
						/>
					</div>
				</div>
			)}
			<div
				className={headerStyles.findRow}
				data-layout={hasChips ? "chipsBelow" : "oneRow"}
			>
				<div className={headerStyles.rowLine}>{filterGroup}</div>
				{hasChips && (
					<div className={`${headerStyles.rowLine} ${headerStyles.chipsRow}`}>
						{chipBar}
					</div>
				)}
			</div>
		</div>
	);
};

/** The shelf's two book chips, as the page draws them in edit mode. */
const StoryMemberChips = ({
	rows,
	members,
	phone,
}: {
	rows: MemberRows;
	members: MemberScene;
	phone: boolean;
}) => {
	const noDrop = () => {};
	return (
		<>
			<ShelfBookChip
				kind={MEMBER_CHIP.included}
				list={rows.included}
				onRemove={rows.unInclude}
				onClear={rows.clearIncluded}
				onMove={() => rows.move("included")}
				drop={{
					key: chipDropKey("story"),
					over: members !== MEMBER_SCENE.both,
					acknowledged: false,
					acknowledgedDelta: null,
					dragging: members !== MEMBER_SCENE.both,
					onDragOver: noDrop,
					onDragLeave: noDrop,
					onDrop: noDrop,
				}}
				phone={phone}
			/>
			<ShelfBookChip
				kind={MEMBER_CHIP.excluded}
				list={rows.excluded}
				onRemove={rows.putBack}
				onClear={rows.clearExcluded}
				onMove={() => rows.move("excluded")}
				phone={phone}
			/>
		</>
	);
};

const MEMBER_BOOKS = [
	["Madame Bovary", "Gustave Flaubert"],
	["Les Misérables", "Victor Hugo"],
	["Le Horla", "Guy de Maupassant"],
] as const;

/** A change the story pretends to save, with an undo that only logs. */
const storyUndo =
	(what: string) =>
	async (id: string): Promise<UndoEntry | null> => {
		console.info(what, id);
		return { name: what, undo: storyLog(`undo ${what}`), redo: storyLog(what) };
	};

const [MADAME_BOVARY, LES_MISERABLES, LE_HORLA] = makeStoryBooks(3, true).map(
	(book, index) => {
		const [title, author] = MEMBER_BOOKS[index] ?? [book.title, ""];
		const first = book.author_list[0];
		return {
			...book,
			title,
			author_list: first === undefined ? [] : [{ ...first, name: author }],
		};
	},
);

/** Two books added to the shelf by hand, one left out of it. */
const MEMBER_ROWS: MemberRows = {
	included: {
		books: [MADAME_BOVARY, LES_MISERABLES].flatMap((book) =>
			book === undefined ? [] : [book],
		),
		count: 2,
	},
	excluded: {
		books: [LE_HORLA].flatMap((book) => (book === undefined ? [] : [book])),
		count: 1,
	},
	unInclude: storyUndo("remove from shelf"),
	putBack: storyUndo("put back"),
	clearIncluded: storyLog("remove every book added by hand"),
	clearExcluded: storyLog("put back every book left out"),
	move: storyLog("move to the other list"),
};

/** Nothing added or left out yet: only a drag shows the chip. */
const NO_MEMBER_ROWS: MemberRows = {
	...MEMBER_ROWS,
	included: { books: [], count: 0 },
	excluded: { books: [], count: 0 },
};

const SELECTION_ENTRIES = bookMenuEntries(
	{
		"book-mark-finished": storyLog("mark as finished"),
		"book-delete": storyLog("delete"),
	},
	{ count: 3, allFinished: false, fileManagerName: "Finder" },
);

/** The bar on a shelf: Remove from shelf joins Add to shelf. */
const BULK_ITEMS = bulkItems(SELECTION_ENTRIES, storyLog("edit"), {
	shelves: ["English classics", "Unread"].map((name, index) => ({
		id: String(index + 1),
		name,
		filter: { query: "", sortOrder: "authorAz", hideRead: false },
	})),
	addToShelf: storyLog("add to shelf"),
	removeFromShelf: storyLog("remove from shelf"),
	excludesSourceBooks: false,
});

/** The Edit… dialog on three books, one tag ticked to remove. */
const BULK_EDIT: BulkEditModel = {
	open: true,
	title: "Edit 3 books",
	applyLabel: "Apply to 3 books",
	edit: { ...NO_BULK_EDIT, removeTags: ["Romance"] },
	setEdit: storyLog("set edit"),
	bookTags: ["Classics", "Romance"],
	tagSuggestions: TAGS.map((tag) => tag.name),
	canApply: true,
	applying: false,
	error: null,
	start: storyLog("start"),
	close: storyLog("close"),
	apply: storyLog("apply"),
};

const SCENE = {
	emptyMenu: "emptyMenu",
	typedResults: "typedResults",
	sentences: "sentences",
	tickedFirst: "tickedFirst",
	operatorMenu: "operatorMenu",
	wrappingChips: "wrappingChips",
	shelfViewing: "shelfViewing",
	shelfEditing: "shelfEditing",
	memberPopover: "memberPopover",
	memberDragOver: "memberDragOver",
	memberPlaceholder: "memberPlaceholder",
	phoneMembers: "phoneMembers",
	saveMenu: "saveMenu",
	shelfMenu: "shelfMenu",
	bulkBar: "bulkBar",
	bulkMore: "bulkMore",
	bulkEdit: "bulkEdit",
	phoneSheet: "phoneSheet",
	phoneBulkBar: "phoneBulkBar",
	noneChips: "noneChips",
	seriesValues: "seriesValues",
	typedNone: "typedNone",
	filterGroups: "filterGroups",
	filterGroupsShelf: "filterGroupsShelf",
	filterGroupsPhone: "filterGroupsPhone",
} as const;

type SceneName = (typeof SCENE)[keyof typeof SCENE];

interface SceneProps {
	scene: SceneName;
	os: OperatingSystem;
}

const SHELF = "French fantasy";

const Scene = ({ scene, os }: SceneProps) => {
	const phone =
		scene === SCENE.phoneSheet ||
		scene === SCENE.phoneBulkBar ||
		scene === SCENE.phoneMembers ||
		scene === SCENE.filterGroupsPhone;
	const bulk =
		scene === SCENE.bulkBar ||
		scene === SCENE.bulkMore ||
		scene === SCENE.bulkEdit ||
		scene === SCENE.phoneBulkBar;
	return (
		<Look os={os} phone={phone}>
			{scene === SCENE.emptyMenu && (
				<Bar os={os} initial={ALL_BOOKS} menuOpen />
			)}
			{scene === SCENE.typedResults && (
				<Bar os={os} initial={ALL_BOOKS} menuOpen />
			)}
			{scene === SCENE.sentences && <Bar os={os} initial={SENTENCES} />}
			{scene === SCENE.noneChips && <Bar os={os} initial={NONE_CHIPS} />}
			{(scene === SCENE.seriesValues || scene === SCENE.typedNone) && (
				<Bar os={os} initial={ALL_BOOKS} menuOpen />
			)}
			{scene === SCENE.tickedFirst && <Bar os={os} initial={TWO_TAGS} />}
			{scene === SCENE.shelfViewing && (
				<Bar
					os={os}
					initial={LAYER}
					shelf={{ name: SHELF, edited: false, editing: false }}
				/>
			)}
			{scene === SCENE.operatorMenu && <Bar os={os} initial={TWO_TAGS} />}
			{scene === SCENE.wrappingChips && <Bar os={os} initial={SIX_CHIPS} />}
			{scene === SCENE.shelfEditing && (
				<Bar
					os={os}
					initial={SENTENCES}
					shelf={{ name: SHELF, edited: false, editing: true }}
				/>
			)}
			{(scene === SCENE.memberPopover || scene === SCENE.phoneMembers) && (
				<Bar
					os={os}
					initial={SENTENCES}
					phone={phone}
					shelf={{ name: SHELF, edited: false, editing: true }}
				/>
			)}
			{scene === SCENE.memberDragOver && (
				<Bar
					os={os}
					initial={SENTENCES}
					shelf={{ name: SHELF, edited: false, editing: true }}
					members={MEMBER_SCENE.dragOver}
				/>
			)}
			{scene === SCENE.memberPlaceholder && (
				<Bar
					os={os}
					initial={SENTENCES}
					shelf={{ name: SHELF, edited: false, editing: true }}
					members={MEMBER_SCENE.placeholder}
				/>
			)}
			{scene === SCENE.saveMenu && (
				<Bar
					os={os}
					initial={SENTENCES}
					shelf={{ name: SHELF, edited: true, editing: true }}
				/>
			)}
			{scene === SCENE.shelfMenu && (
				<Bar
					os={os}
					initial={SENTENCES}
					shelf={{ name: SHELF, edited: false, editing: false }}
				/>
			)}
			{bulk && (
				<>
					<Bar
						os={os}
						initial={LAYER}
						phone={phone}
						shelf={{ name: SHELF, edited: false, editing: false }}
					/>
					<BulkBarComponent
						count={3}
						items={BULK_ITEMS}
						phone={phone}
						onDeselect={storyLog("deselect")}
					/>
				</>
			)}
			{scene === SCENE.bulkEdit && <BulkEditDialog model={BULK_EDIT} />}
			{scene === SCENE.phoneSheet && (
				<Bar os={os} initial={SENTENCES} menuOpen phone />
			)}
			{scene === SCENE.filterGroups && (
				<Bar os={os} initial={ALL_BOOKS} expression={GROUPS} />
			)}
			{scene === SCENE.filterGroupsShelf && (
				<Bar
					os={os}
					initial={ALL_BOOKS}
					expression={GROUPS}
					shelf={{ name: SHELF, edited: false, editing: true }}
				/>
			)}
			{scene === SCENE.filterGroupsPhone && (
				<Bar os={os} initial={ALL_BOOKS} expression={GROUPS} menuOpen phone />
			)}
		</Look>
	);
};

const meta: Meta<typeof Scene> = {
	title: "Components/Organisms/Filter bar",
	component: Scene,
	parameters: { layout: "fullscreen" },
};
export default meta;

type Story = StoryObj<typeof Scene>;

const body = () => within(document.body);

/** Typing "fan" finds the tag field's values and the field itself. */
const typeFan: Story["play"] = async () => {
	const search = await body().findByRole("combobox", { name: /filter/i });
	await userEvent.type(search, "fan");
	await waitFor(() =>
		expect(body().getAllByRole("option").length).toBeGreaterThan(1),
	);
};

/** Typing "none" finds None in every field that has books without a value. */
const typeNone: Story["play"] = async () => {
	const search = await body().findByRole("combobox", { name: /filter/i });
	await userEvent.type(search, "none");
	await body().findByRole("option", { name: "Series is None" });
};

/** Series opens its values: None first, then the series. */
const openSeries: Story["play"] = async () => {
	await userEvent.click(
		await body().findByRole("option", { name: /^series, choose values/i }),
	);
	await body().findByRole("option", { name: /none/i });
};

/** The tags chip's values open its picker: ticked first, then the rest. */
const openPicker: Story["play"] = async ({ canvasElement }) => {
	const value = await waitFor(() => {
		const part = canvasElement.querySelector<HTMLElement>(
			'[data-part="value"]',
		);
		if (part === null) throw new Error("No chip yet");
		return part;
	});
	await userEvent.click(value);
	await body().findByRole("listbox");
};

/** Presses a pull-down, as a pointer does: it opens on press. */
const pressMenuButton = async (canvasElement: HTMLElement, name: RegExp) => {
	const button = await within(canvasElement).findByRole("button", { name });
	button.focus();
	await userEvent.keyboard("{ArrowDown}");
	await body().findByRole("menu");
};

const pressPullDown =
	(name: RegExp): Story["play"] =>
	({ canvasElement }) =>
		pressMenuButton(canvasElement, name);

export const EmptyMenu: Story = {
	args: { scene: SCENE.emptyMenu, os: "macos" },
};

export const TypedResults: Story = {
	args: { scene: SCENE.typedResults, os: "macos" },
	play: typeFan,
};

export const Sentences: Story = {
	args: { scene: SCENE.sentences, os: "macos" },
};

export const NoneChips: Story = {
	args: { scene: SCENE.noneChips, os: "macos" },
};

export const SeriesValues: Story = {
	args: { scene: SCENE.seriesValues, os: "macos" },
	play: openSeries,
};

export const TypedNone: Story = {
	args: { scene: SCENE.typedNone, os: "macos" },
	play: typeNone,
};

export const TickedFirst: Story = {
	args: { scene: SCENE.tickedFirst, os: "macos" },
	play: openPicker,
};

export const ShelfViewing: Story = {
	args: { scene: SCENE.shelfViewing, os: "macos" },
};

export const ShelfEditing: Story = {
	args: { scene: SCENE.shelfEditing, os: "macos" },
};

/** Opens the "Book is any of" chip's books. */
const openAddedBooks: Story["play"] = async ({ canvasElement }) => {
	const value = await within(canvasElement).findByRole("button", {
		name: /2 books: show/i,
	});
	await userEvent.click(value);
	await body().findByRole("dialog", { name: /books added by hand/i });
};

/** Opens the books, then takes the first off the shelf: Undo stands in its row. */
const removeAddedBook: Story["play"] = async (context) => {
	await openAddedBooks(context);
	const [first] = await body().findAllByRole("button", {
		name: /from the shelf/i,
	});
	if (first !== undefined) await userEvent.click(first);
	await body().findByRole("button", { name: "Undo" });
};

export const BookChipsPopover: Story = {
	args: { scene: SCENE.memberPopover, os: "macos" },
	play: openAddedBooks,
};

export const BookChipsRemoved: Story = {
	args: { scene: SCENE.memberPopover, os: "macos" },
	play: removeAddedBook,
};

/** Covers held over the chip: it lights up in brass. */
export const BookChipsDragOver: Story = {
	args: { scene: SCENE.memberDragOver, os: "macos" },
};

/** Nothing added yet: a drag shows a dashed chip to drop the first book on. */
export const BookChipsPlaceholder: Story = {
	args: { scene: SCENE.memberPlaceholder, os: "macos" },
};

/** A phone: the books open in a sheet from the bottom edge. */
export const PhoneBookChips: Story = {
	args: { scene: SCENE.phoneMembers, os: "macos" },
	play: async ({ canvasElement }) => {
		await userEvent.click(
			await within(canvasElement).findByRole("button", {
				name: /2 books: show/i,
			}),
		);
	},
};

/** Opens the split Save button's menu, from its chevron. */
const openSaveMenu: Story["play"] = async ({ canvasElement }) => {
	const chevron = await within(canvasElement).findByRole("button", {
		name: /more ways to save/i,
	});
	await userEvent.click(chevron);
	await body().findByRole("menu");
};

export const SaveMenu: Story = {
	args: { scene: SCENE.saveMenu, os: "macos" },
	play: openSaveMenu,
};

export const ShelfMenu: Story = {
	args: { scene: SCENE.shelfMenu, os: "macos" },
	play: pressPullDown(/shelf actions/i),
};

export const BulkBar: Story = {
	args: { scene: SCENE.bulkBar, os: "macos" },
};

/** Windows' selection-bar styling, for comparison with the Mac's. */
export const BulkBarWindows: Story = {
	args: { scene: SCENE.bulkBar, os: "windows" },
};

/** Opens the bar's Add to shelf menu, listing the shelves. */
const openBulkMore: Story["play"] = ({ canvasElement }) =>
	pressMenuButton(canvasElement, /add to shelf/i);

/** Opens a phone's More menu, holding Delete… */
const openPhoneMore: Story["play"] = ({ canvasElement }) =>
	pressMenuButton(canvasElement, /^more$/i);

export const BulkMore: Story = {
	args: { scene: SCENE.bulkMore, os: "macos" },
	play: openBulkMore,
};

export const BulkEdit: Story = {
	args: { scene: SCENE.bulkEdit, os: "macos" },
};

export const PhoneBulkBar: Story = {
	args: { scene: SCENE.phoneBulkBar, os: "macos" },
};

export const PhoneBulkMore: Story = {
	args: { scene: SCENE.phoneBulkBar, os: "macos" },
	play: openPhoneMore,
};

/** The operator ("is all of") opens the operators the chip can take. */
const openOperator: Story["play"] = ({ canvasElement }) =>
	pressMenuButton(canvasElement, /tag is all of: change/i);

export const OperatorMenu: Story = {
	args: { scene: SCENE.operatorMenu, os: "macos" },
	play: openOperator,
};

/** Six chips fold behind "N more"; Clear and Save… sit beside Filter. */
export const WrappingChips: Story = {
	args: { scene: SCENE.wrappingChips, os: "macos" },
};

export const PhoneSheet: Story = {
	args: { scene: SCENE.phoneSheet, os: "macos" },
};

export const FilterGroups: Story = {
	args: { scene: SCENE.filterGroups, os: "macos" },
};
export const FilterGroupsShelf: Story = {
	args: { scene: SCENE.filterGroupsShelf, os: "macos" },
};
export const FilterGroupsPhone: Story = {
	args: { scene: SCENE.filterGroupsPhone, os: "macos" },
};
