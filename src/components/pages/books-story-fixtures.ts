import type {
	BookListField,
	FilterValue,
	LibraryAuthor,
	LibraryBook,
	LibraryBookFilter,
	LibraryBookQuery,
	LibrarySeries,
	LibraryTag,
} from "@/bindings";
import { none, some } from "@/lib/option";
import { createWebPlatform } from "@/lib/platform/create";
import { fileManagerNameFor } from "@/lib/platform/file-opener/file-manager-name";
import type { OperatingSystem } from "@/lib/platform/os";
import type { PlatformAdapter } from "@/lib/platform/types";
import {
	BookDeletion,
	type Library,
	type LocalBookImports,
} from "@/lib/services/library";

export const storyLog =
	(what: string) =>
	async (...args: unknown[]) => {
		console.info(what, ...args);
	};

const TITLES = [
	"Middlemarch",
	"The Rings of Saturn",
	"Pale Fire",
	"Housekeeping",
	"The Remains of the Day",
	"Austerlitz",
	"Mrs Dalloway",
	"The Leopard",
	"Stoner",
	"Gilead",
	"A Month in the Country",
	"The Blue Flower",
	"Wide Sargasso Sea",
	"The Waves",
	"Invisible Cities",
	"Disgrace",
	"The Sea, the Sea",
	"Light Years",
	"The Hours",
	"Small Things Like These",
];
const AUTHORS = [
	"George Eliot",
	"W. G. Sebald",
	"Vladimir Nabokov",
	"Marilynne Robinson",
	"Kazuo Ishiguro",
	"Virginia Woolf",
	"Italo Calvino",
	"Penelope Fitzgerald",
];
const SERIES = ["Collected Novels", "The Emigrants", "Mrs Dalloway's Party"];
const GENRES = [
	"Literary Fiction",
	"Historical Fiction",
	"Modernism",
	"Fantasy",
];

const PALETTES = [
	["#2f4858", "#f6ae2d"],
	["#7a2e3a", "#f2d0a4"],
	["#1d3557", "#a8dadc"],
	["#386641", "#f2e8cf"],
	["#3d348b", "#f7b801"],
	["#6d597a", "#eaac8b"],
] as const;

const cover = (title: string, index: number): string => {
	const [ink, paper] = PALETTES[index % PALETTES.length] ?? PALETTES[0];
	return `data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300"><rect width="200" height="300" fill="${ink}"/><rect x="16" y="180" width="168" height="2" fill="${paper}"/><text x="18" y="60" font-family="Georgia" font-size="22" fill="${paper}">${title.slice(0, 14)}</text></svg>`,
	)}`;
};

const DESCRIPTION = Array.from(
	{ length: 4 },
	(_, index) =>
		`<p>Paragraph ${index + 1}. A provincial town, a marriage that fails its promise, a doctor who wants to reform medicine and a young woman who wants to do some lasting good. Eliot follows a whole community through the years before the Reform Act with a patience that makes every life in it matter.</p>`,
).join("");

/** Books with covers, local files on the desktop and server files on the web. */
const seriesPosition = (index: number): number => {
	const nth = Math.floor(index / (3 * SERIES.length));
	return nth < 2 ? nth + 1 : nth + 2;
};

export const makeStoryBooks = (count: number, local: boolean): LibraryBook[] =>
	Array.from({ length: count }, (_, index) => {
		const round = Math.floor(index / TITLES.length);
		const title = `${TITLES[index % TITLES.length]}${round > 0 ? ` ${round + 1}` : ""}`;
		const author = AUTHORS[index % AUTHORS.length] ?? "Anonymous";
		const fileBase = `/Users/reader/Calibre Library/${author}/${title} (${index})/${title} - ${author}`;
		return {
			id: `book-${String(index).padStart(4, "0")}`,
			uuid: null,
			title,
			sortable_title: title,
			author_list: [
				{
					id: `author-${index % AUTHORS.length}`,
					name: author,
					sortable_name: author,
					book_count: 1,
				},
			],
			tag_list: ["Fiction", GENRES[index % GENRES.length] ?? "Classics"],
			description: DESCRIPTION,
			file_list: local
				? [
						{
							Local: {
								path: `${fileBase}.epub`,
								mime_type: "application/epub+zip",
							},
						},
						{
							Local: { path: `${fileBase}.pdf`, mime_type: "application/pdf" },
						},
					]
				: [
						{
							Remote: {
								url: `https://books.example/files/EPUB/${encodeURIComponent(title)}.epub`,
							},
						},
					],
			cover_image: {
				kind: "Remote",
				url: cover(title, index),
				local_path: null,
			},
			identifier_list: [
				{ id: 1, label: "isbn", value: "9780141439549" },
				{ id: 2, label: "openlibrary", value: "OL45804W" },
			],
			is_read: index % 5 === 3,
			series:
				index % 3 === 0 ? (SERIES[(index / 3) % SERIES.length] ?? null) : null,
			// Each series numbered 1, 2, 4, …: its third book is missing.
			series_index: index % 3 === 0 ? seriesPosition(index) : null,
			language_list: [
				index % 7 === 2 ? "fra" : index % 11 === 5 ? "deu" : "eng",
			],
			added_at: "2026-11-10T10:00:00Z",
		};
	});

const countBy = (names: string[]): Map<string, number> => {
	const counts = new Map<string, number>();
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
	return counts;
};

/** The library's lists, with book counts, as the store holds them. */
export const storyLists = (
	books: LibraryBook[],
): {
	authors: LibraryAuthor[];
	series: LibrarySeries[];
	tags: LibraryTag[];
} => {
	const authorCounts = countBy(
		books.flatMap((book) => book.author_list.map((author) => author.id)),
	);
	const seriesCounts = countBy(books.flatMap((book) => book.series ?? []));
	const tagCounts = countBy(books.flatMap((book) => book.tag_list));
	return {
		authors: AUTHORS.map((name, index) => ({
			id: `author-${index}`,
			name,
			sortable_name: name,
			book_count: authorCounts.get(`author-${index}`) ?? 0,
		})),
		series: [...seriesCounts].map(([name, book_count]) => ({
			id: SERIES.indexOf(name) + 1,
			name,
			book_count,
		})),
		tags: [...tagCounts].map(([name, book_count], index) => ({
			id: index + 1,
			name,
			book_count,
		})),
	};
};

const LONG_TITLE =
	"The Unfortunate Traveller, or The Life of Jack Wilton, with Some Account of His Wanderings Through the Courts of Europe";
const CO_AUTHORS = [
	"Neil Gaiman",
	"Terry Pratchett",
	"Ursula K. Le Guin",
	"Gene Wolfe",
];
const DAY_MS = 24 * 60 * 60 * 1000;
const NEWEST_ADDED = Date.parse("2026-11-10T10:00:00Z");

/**
 * The same books with the awkward cases a list row must handle: the second
 * has a very long title and the third several authors. Each was added a few
 * days before the one above it, so the list reads as sorted newest first
 * (the fake library does not sort).
 */
export const makeVariedStoryBooks = (
	count: number,
	local: boolean,
): LibraryBook[] =>
	makeStoryBooks(count, local).map((book, index) => {
		const added_at = new Date(NEWEST_ADDED - index * 3 * DAY_MS).toISOString();
		if (index === 1) {
			return {
				...book,
				title: LONG_TITLE,
				sortable_title: LONG_TITLE,
				cover_image: book.cover_image && {
					...book.cover_image,
					url: cover(LONG_TITLE, index),
				},
				added_at,
			};
		}
		if (index === 2) {
			return {
				...book,
				author_list: CO_AUTHORS.map((name, authorIndex) => ({
					id: `co-author-${authorIndex}`,
					name,
					sortable_name: name,
					book_count: 1,
				})),
				added_at,
			};
		}
		return { ...book, added_at };
	});

/** An in-memory library: pages, search, finished flags and deletes all work. */
type StoryDimension = "read" | "sequence" | "language" | "format" | "tag";

const storyFormats = (book: LibraryBook): string[] =>
	book.file_list.map((file) => {
		const path = "Local" in file ? file.Local.path : file.Remote.url;
		return path.slice(path.lastIndexOf(".") + 1).toUpperCase();
	});

/** The story library's filter, as libcalibre's; `skip` leaves one off. */
const storyMatches = (
	book: LibraryBook,
	query: LibraryBookQuery,
	skip?: StoryDimension,
): boolean => {
	const allLists = storyListsCache;
	const seriesNames = (query.series_ids ?? []).map(
		(id) => allLists?.series.find((series) => series.id === id)?.name,
	);
	const tagNames = (query.tag_ids ?? []).map(
		(id) => allLists?.tags.find((tag) => tag.id === id)?.name,
	);
	const text = query.text?.toLowerCase() ?? "";
	const inSeries = book.series !== null;
	return (
		(skip === "read" ||
			((!query.hide_read || !book.is_read) &&
				(query.read_state !== "Read" || book.is_read) &&
				(query.read_state !== "Unread" || !book.is_read))) &&
		(query.author_ids ?? []).every((id) =>
			book.author_list.some((author) => author.id === id),
		) &&
		seriesNames.every((name) => book.series === name) &&
		(skip === "tag" ||
			tagNames.every(
				(name) => name !== undefined && book.tag_list.includes(name),
			)) &&
		(skip === "language" ||
			(query.languages ?? []).every((language) =>
				book.language_list.includes(language),
			)) &&
		(skip === "format" ||
			(query.formats ?? []).every((format) =>
				storyFormats(book).includes(format.toUpperCase()),
			)) &&
		(skip === "sequence" ||
			!query.sequence ||
			(query.sequence === "Standalone"
				? !inSeries
				: query.sequence === "InSeries"
					? inSeries
					: inSeries && book.series_index === 1)) &&
		(text === "" ||
			book.title.toLowerCase().includes(text) ||
			book.author_list.some((author) =>
				author.name.toLowerCase().includes(text),
			))
	);
};

let storyListsCache: ReturnType<typeof storyLists> | null = null;

/** One field's values among `matching`, in name order, as the server lists them. */
const storyFieldValues = (
	matching: LibraryBook[],
	field: BookListField,
	lists: ReturnType<typeof storyLists>,
): FilterValue[] => {
	const named = new Map<string | number, string>();
	for (const book of matching) {
		if (field === "Authors")
			for (const author of book.author_list) named.set(author.id, author.name);
		if (field === "Series" && book.series !== null) {
			const series = lists.series.find((entry) => entry.name === book.series);
			if (series !== undefined) named.set(series.id, series.name);
		}
		if (field === "Tags")
			for (const name of book.tag_list) {
				const tag = lists.tags.find((entry) => entry.name === name);
				if (tag !== undefined) named.set(tag.id, tag.name);
			}
		if (field === "Languages")
			for (const code of book.language_list) named.set(code, code);
		if (field === "Formats")
			for (const format of storyFormats(book)) named.set(format, format);
	}
	return [...named]
		.map(([value, name]) => ({ value, name }))
		.sort((a, b) => a.name.localeCompare(b.name));
};

const storyFilterQuery = (
	filter: LibraryBookFilter,
	like: LibraryBookQuery,
): LibraryBookQuery => ({
	text: filter.text ?? null,
	author_ids: filter.author_ids ?? [],
	series_ids: filter.series_ids ?? [],
	tag_ids: filter.tag_ids ?? [],
	publisher_ids: filter.publisher_ids ?? [],
	languages: filter.languages ?? [],
	formats: filter.formats ?? [],
	excluded_author_ids: filter.excluded_author_ids ?? [],
	excluded_series_ids: filter.excluded_series_ids ?? [],
	excluded_tag_ids: filter.excluded_tag_ids ?? [],
	excluded_publisher_ids: filter.excluded_publisher_ids ?? [],
	excluded_languages: filter.excluded_languages ?? [],
	excluded_formats: filter.excluded_formats ?? [],
	only_included: filter.only_included ?? false,
	rules: filter.rules ?? null,
	match_any: filter.match_any ?? [],
	hide_read: filter.hide_read ?? false,
	empty_fields: filter.empty_fields ?? [],
	excluded_empty_fields: filter.excluded_empty_fields ?? [],
	sequence: filter.sequence ?? null,
	read_state: filter.read_state ?? null,
	sort: like.sort,
	limit: 0,
	offset: 0,
});

export const fakeStoryLibrary = (
	books: LibraryBook[],
	{ readOnly = false }: { readOnly?: boolean } = {},
): Library => {
	let shelf = [...books];
	storyListsCache = storyLists(books);
	const queryBooks = async (query: LibraryBookQuery) => {
		const matching = shelf.filter((book) => storyMatches(book, query));
		const offset = query.offset ?? 0;
		const items =
			query.limit === null
				? matching.slice(offset)
				: matching.slice(offset, offset + query.limit);
		await new Promise((resolve) => setTimeout(resolve, 30));
		return { items, total: matching.length };
	};
	const queryBookFacets = async (query: LibraryBookQuery) => {
		const without = (dimension: StoryDimension) =>
			shelf.filter((book) => storyMatches(book, query, dimension));
		const count = (values: string[]) =>
			[...countBy(values)]
				.map(([value, n]) => ({ value, count: n }))
				.sort((x, y) => y.count - x.count);
		const readSet = without("read");
		const sequenceSet = without("sequence");
		const tagSet = without("tag");
		const lists = storyLists(books);
		return {
			total: shelf.filter((book) => storyMatches(book, query)).length,
			has_read_column: true,
			read: readSet.filter((book) => book.is_read).length,
			unread: readSet.filter((book) => !book.is_read).length,
			first_in_series: sequenceSet.filter(
				(book) => book.series !== null && (book.series_index ?? 0) <= 1,
			).length,
			in_series: sequenceSet.filter((book) => book.series !== null).length,
			standalone: sequenceSet.filter((book) => book.series === null).length,
			languages: count(
				without("language").flatMap((book) => book.language_list),
			),
			formats: count(without("format").flatMap(storyFormats)),
			tags: count(tagSet.flatMap((book) => book.tag_list))
				.slice(0, 8)
				.map(({ value, count: n }) => ({
					id: lists.tags.find((tag) => tag.name === value)?.id ?? 0,
					name: value,
					count: n,
				})),
			authors: [],
		};
	};
	const listFilterFields = async (query: LibraryBookQuery) => {
		const lists = storyLists(books);
		const matching = shelf.filter((book) => storyMatches(book, query));
		return (
			[
				"Authors",
				"Series",
				"Tags",
				"Publishers",
				"Languages",
				"Formats",
			] as const
		).filter((field) => storyFieldValues(matching, field, lists).length > 0);
	};
	const listAuthors = async () => storyLists(books).authors;
	const listSeries = async () => storyLists(books).series;
	const listTags = async () => storyLists(books).tags;
	const listPublishers = async () => [];
	const library: Partial<Library> = {
		readOnly,
		bookDeletion: readOnly ? BookDeletion.permanent : BookDeletion.trash,
		// Takes books, so the toolbar shows Add Book as the app does.
		uploads: {
			list: async () => ({ uploads: [] }),
		} as Partial<LocalBookImports> as LocalBookImports,
		queryBooks,
		queryBookView: async (request) => {
			const include = new Set(request.include ?? []);
			const page = await queryBooks(request.query);
			const baseQuery =
				request.base_query === undefined || request.base_query === null
					? null
					: storyFilterQuery(request.base_query, request.query);
			const facets = include.has("Facets")
				? await queryBookFacets(request.query)
				: null;
			const baseFacets =
				include.has("BaseFacets") && baseQuery !== null
					? await queryBookFacets(baseQuery)
					: null;
			const filterFields = include.has("FilterFields")
				? await listFilterFields(request.query)
				: null;
			const baseTotal = include.has("BaseTotal")
				? (baseFacets?.total ??
					(baseQuery === null
						? null
						: (await queryBookFacets(baseQuery)).total))
				: null;
			return {
				items: page.items,
				total: page.total,
				next_cursor: null,
				base_total: baseTotal,
				facets,
				base_facets: baseFacets,
				filter_fields: filterFields,
			};
		},
		querySubjectView: async (request) => ({
			authors:
				request.kind === undefined ||
				request.kind === null ||
				request.kind === "Authors"
					? await listAuthors()
					: [],
			series:
				request.kind === undefined ||
				request.kind === null ||
				request.kind === "Series"
					? await listSeries()
					: [],
			tags:
				request.kind === undefined ||
				request.kind === null ||
				request.kind === "Tags"
					? await listTags()
					: [],
			publishers:
				request.kind === undefined ||
				request.kind === null ||
				request.kind === "Publishers"
					? await listPublishers()
					: [],
		}),
		queryBookFacets,
		listFilterValues: async (query, field, search, limit) => {
			// A field combining by any of lists the books the rest keeps.
			const scope: LibraryBookQuery = query.match_any?.includes(field)
				? {
						...query,
						...(field === "Tags" ? { tag_ids: [] } : {}),
						...(field === "Authors" ? { author_ids: [] } : {}),
					}
				: query;
			const lists = storyLists(books);
			const values = storyFieldValues(
				shelf.filter((book) => storyMatches(book, scope)),
				field,
				lists,
			);
			const needle = search?.trim().toLowerCase() ?? "";
			const found = values.filter((entry) =>
				entry.name.toLowerCase().includes(needle),
			);
			const max = limit ?? found.length;
			return { values: found.slice(0, max), more: found.length > max };
		},
		listFilterFields,
		ensureCoverThumbnails: async () => [],
		listCoverThumbnails: async () => [],
		warmCoverThumbnails: async () => [],
		listAuthors,
		listSeries,
		listTags,
		listPublishers,
		updateBook: async (id, update) => {
			shelf = shelf.map((book) =>
				book.id === id && update.is_read !== null
					? { ...book, is_read: update.is_read }
					: book,
			);
		},
		deleteBooks: async (ids) => {
			shelf = shelf.filter((book) => !ids.includes(book.id));
			return { deleted: ids.length, folder_failures: [] };
		},
	};
	return library as Library;
};

const svgIcon = (body: string) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`,
	)}`;

const BOOKS_APP = {
	name: "Books",
	iconDataUrl: svgIcon(
		'<rect x="4" y="4" width="56" height="56" rx="13" fill="#f08a24"/><path d="M18 44c6-2 11-2 14 1 3-3 8-3 14-1V20c-6-2-11-2-14 1-3-3-8-3-14-1Z" fill="#fff"/>',
	),
};

/** The desktop app's platform, with file actions logged to the console. */
export const desktopStoryPlatform = (os: OperatingSystem): PlatformAdapter => {
	const web = createWebPlatform();
	return {
		...web,
		os,
		capabilities: {
			...web.capabilities,
			supportsNativeWindows: true,
			canOpenLocalPaths: true,
			canRevealInFileManager: true,
		},
		fileOpener: {
			...web.fileOpener,
			fileManagerName: fileManagerNameFor(os),
			openPath: storyLog("open"),
			revealInFileManager: storyLog("reveal"),
			quickLook: os === "macos" ? some(storyLog("quick look")) : none(),
			defaultApp: async () => (os === "macos" ? some(BOOKS_APP) : none()),
		},
		window: { ...web.window, startDrag: some(storyLog("start drag")) },
		clipboard: { writeText: storyLog("copy") },
	};
};

export const webStoryPlatform = (os: OperatingSystem): PlatformAdapter => ({
	...createWebPlatform(),
	os,
});
