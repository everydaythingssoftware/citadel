import type {
	AuthorUpdate,
	BookCustomValue,
	BookListField,
	BookUpdate,
	BookViewInclude,
	BookViewQuery,
	BookViewResponse,
	CoverThumbnail,
	CustomColumnDef,
	CustomValueDto,
	DeleteBooksOutcome,
	FilterPath,
	FilterValuePage,
	FilterValuesQuery,
	LibraryAuthor,
	LibraryBook,
	LibraryBookFacets,
	LibraryBookPage,
	LibraryBookQuery,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
	NewAuthor,
	SubjectViewQuery,
	SubjectViewResponse,
} from "@/bindings";

export type {
	BookViewInclude,
	BookViewQuery,
	BookViewResponse,
	SubjectViewQuery,
	SubjectViewResponse,
};
import type { components } from "@/lib/api/schema.generated";

/** How many values a filter field lists unless told otherwise. */
export const FILTER_VALUES_LIMIT = 200;
/** The most values one request lists: the server refuses more. */
const MAX_FILTER_VALUES = 1000;

/**
 * The request for {@link Library.listFilterValues}: a blank search is no
 * search, and the limit is kept between 1 and the most one request lists.
 */
export const filterValuesRequest = (
	query: LibraryBookQuery,
	field: BookListField,
	search: string | null = null,
	limit: number = FILTER_VALUES_LIMIT,
	at: FilterPath | null = null,
): FilterValuesQuery => ({
	query,
	field,
	search: search !== null && search.trim().length > 0 ? search : null,
	limit: Math.min(Math.max(Math.trunc(limit), 1), MAX_FILTER_VALUES),
	...(at !== null ? { at } : {}),
});

export const DeviceType = {
	externalDrive: "EXTERNAL_DRIVE",
} as const;
export type TDeviceType = (typeof DeviceType)[keyof typeof DeviceType];
/** How a library disposes of a deleted book's files. */
export const BookDeletion = {
	trash: "trash",
	permanent: "permanent",
} as const;
export type TBookDeletion = (typeof BookDeletion)[keyof typeof BookDeletion];

/**
 * A book waiting for review: a file being uploaded to, or waiting in, the
 * server's staging area, or a file the desktop has read where it is.
 */
export type StagedUpload = Omit<
	components["schemas"]["StagedUpload"],
	"expiresAt"
> & {
	/** When the server discards it; the desktop keeps books until it quits. */
	expiresAt?: string;
};
/** What the server read from an uploaded file, for review. */
export type StagedBook = components["schemas"]["StagedBook"];
/** The reviewed metadata a staged upload is added to the library with. */
export type ReviewedBook = components["schemas"]["CommitUpload"];
/** Where a reviewed book goes: a new book, or another format of one already there. */
export type AddTo = components["schemas"]["AddTo"];
/** A book already in the library that a new one may duplicate. */
export type BookMatch = components["schemas"]["BookMatch"];
/** What a book being reviewed is checked against the library with. */
export type BookCandidate = components["schemas"]["BookCandidate"];

export interface UploadLimits {
	maxFileBytes: number;
	chunkBytes: number;
	/** How long a finished upload waits to be added or skipped. */
	reviewSeconds: number;
}

export const UploadFailure = {
	/** The connection dropped or timed out; the chunk can be resent. */
	network: "network",
	aborted: "aborted",
	/** The server's offset moved on; resume from its `receivedBytes`. */
	conflict: "conflict",
	unauthorized: "unauthorized",
	notFound: "notFound",
	tooLarge: "tooLarge",
	storageFull: "storageFull",
	invalid: "invalid",
	/** The file is one Citadel won't read (an EPUB past its parsing limits). */
	refused: "refused",
	readOnly: "readOnly",
	server: "server",
} as const;
export type TUploadFailure = (typeof UploadFailure)[keyof typeof UploadFailure];

export class UploadError extends Error {
	constructor(
		readonly failure: TUploadFailure,
		message: string,
	) {
		super(message);
		this.name = "UploadError";
	}
}

export interface UploadChunk {
	uploadId: string;
	offset: number;
	body: Blob;
	signal?: AbortSignal;
	onProgress?: (sentBytes: number) => void;
	onSent?: () => void;
}

/** What every way of adding books by review shares, once a book is staged. */
interface BookStaging {
	/** Absolute URL of the cover preview, for a book with `coverUrl`. */
	coverUrl(uploadId: string): string;
	/**
	 * Adds a staged book: to a new book or an existing one (`book.addTo`),
	 * with the files of `book.also` as further formats.
	 */
	commit(uploadId: string, book: ReviewedBook): Promise<LibraryBook>;
	cancel(uploadId: string): Promise<void>;
	/** Books already in the library that `candidate` may duplicate. */
	findMatches(candidate: BookCandidate): Promise<BookMatch[]>;
}

/**
 * Adding books by uploading them to a Citadel server. Failures reject with an
 * {@link UploadError} so callers can tell a retryable network blip from a
 * refusal.
 */
export interface BookUploads extends BookStaging {
	list(): Promise<{ limits: UploadLimits; uploads: StagedUpload[] }>;
	create(file: { name: string; size: number }): Promise<StagedUpload>;
	status(uploadId: string): Promise<StagedUpload>;
	sendChunk(chunk: UploadChunk): Promise<StagedUpload>;
}

/**
 * Adding books from files on this computer: each is read where it is, and
 * copied into the library only once it's added. A file that can't be added
 * rejects with an {@link UploadError} of `invalid`.
 */
export interface LocalBookImports extends BookStaging {
	list(): Promise<{ uploads: StagedUpload[] }>;
	stage(path: string): Promise<StagedUpload>;
}

/** How a library takes new books for review. */
export type BookIntake = BookUploads | LocalBookImports;

export const isLocalImports = (
	intake: BookIntake,
): intake is LocalBookImports => "stage" in intake;

export interface QueryBooksOptions {
	signal?: AbortSignal;
}

export interface QueryBookViewOptions {
	signal?: AbortSignal;
}

export interface Library {
	readonly readOnly: boolean;
	readonly bookDeletion: TBookDeletion;
	/**
	 * Present when new books can be added to this library by review: a
	 * server library opened for writing takes uploads, and a desktop library
	 * reads files in place.
	 */
	readonly uploads?: BookIntake;
	listCustomColumns(): Promise<CustomColumnDef[]>;
	getCustomValuesForBook(bookId: string): Promise<BookCustomValue[]>;
	setCustomValue(
		bookId: string,
		columnId: number,
		value: CustomValueDto | null,
	): Promise<void>;
	addBookGenres(bookId: string, genres: string[]): Promise<void>;
	/**
	 * Set a cover from a metadata result's `cover_id`; Citadel fetches the
	 * image. Rejects with `CoverExpiredError` once the ID has expired.
	 */
	setBookCoverFromMetadata(bookId: string, coverId: string): Promise<void>;
	/** Set a cover from an image file the user chose. */
	setBookCoverFromFile(bookId: string, image: Blob): Promise<void>;
	createAuthors(newAuthors: NewAuthor[]): Promise<LibraryAuthor[]>;
	/**
	 * One page of a filtered, sorted book query (the cover grid's data
	 * source). `query.text = null` matches all books; `total` counts the
	 * filtered set ignoring paging.
	 */
	queryBooks(
		query: LibraryBookQuery,
		options?: QueryBooksOptions,
	): Promise<LibraryBookPage>;
	/**
	 * Book counts for a query by read state, series, language, format, tag
	 * and author. Each dimension leaves out the query's own filter on it, so
	 * a chosen language still shows the others' counts. Paging and sort are
	 * ignored.
	 */
	queryBookFacets(query: LibraryBookQuery): Promise<LibraryBookFacets>;
	/**
	 * One batched book view: a sorted page of books plus only the requested
	 * sidecars (facets, base total, base facets, filter fields).
	 */
	queryBookView(
		request: BookViewQuery,
		options?: QueryBookViewOptions,
	): Promise<BookViewResponse>;
	/**
	 * A batched listing of subject values with their book counts.
	 */
	querySubjectView(request: SubjectViewQuery): Promise<SubjectViewResponse>;
	/**
	 * The values of one filter field that occur among the books `query`
	 * keeps, for the Filter menu: on an author's page only their books'
	 * tags, series and co-authors. Pass the page's own query, shelf books
	 * and search included.
	 *
	 * A field combining by any of (in `query.match_any`) leaves its own
	 * included values out of the scope, so its other values can widen the
	 * choice; one combining by all of keeps them, so only values that occur
	 * with them are listed. Left-out values stay left out.
	 *
	 * `search` keeps the values whose name contains it, ignoring case,
	 * starts of names first, then starts of words; a language matches by
	 * its English name or its code. At most `limit` values
	 * ({@link FILTER_VALUES_LIMIT} by default, 1000 at most); `more` says
	 * whether others matched. Authors, series and publishers come by sort
	 * name, tags by name, languages by name and formats by format. Each
	 * value is what the query's list for the field takes: an author's id as
	 * a string, a series', tag's or publisher's id as a number, a language
	 * code or an upper-case format. A language's `name` is its English name
	 * (`languageNameForCode`).
	 *
	 * `has_empty` says whether a book in the field's scope has no value in
	 * it, so "None" (the field in `query.empty_fields`) would keep books.
	 * "None" is one more value of the field: a field in `match_any` keeps
	 * books with no value or any listed value; `excluded_empty_fields`
	 * leaves books with no value out.
	 */
	listFilterValues(
		query: LibraryBookQuery,
		field: BookListField,
		search?: string | null,
		limit?: number,
		at?: FilterPath | null,
	): Promise<FilterValuePage>;
	/**
	 * The value fields with at least one value for `query`, each scoped as
	 * {@link Library.listFilterValues} scopes it, in the Filter menu's
	 * order: to leave out the fields with nothing to choose.
	 */
	listFilterFields(query: LibraryBookQuery): Promise<BookListField[]>;
	/**
	 * One book, hydrated exactly like a `queryBooks` page item. Rejects when
	 * no book has the given id.
	 */
	getBook(bookId: LibraryBook["id"]): Promise<LibraryBook>;
	/**
	 * Grid-sized cover thumbnails for the given
	 * books, generating any that are missing or stale. Books without a
	 * decodable cover are omitted from the result.
	 */
	ensureCoverThumbnails(
		bookIds: LibraryBook["id"][],
	): Promise<CoverThumbnail[]>;
	/**
	 * Every thumbnail already in the backend's index, without validating or
	 * generating anything. Cheap; safe to call at library open to seed
	 * placeholders for the whole library.
	 */
	listCoverThumbnails(): Promise<CoverThumbnail[]>;
	/**
	 * Generates any missing/stale thumbnails for the ENTIRE library and
	 * resolves with the full set. First run on a big library is slow
	 * (decodes every cover once) — call it fire-and-forget.
	 */
	warmCoverThumbnails(): Promise<CoverThumbnail[]>;
	listAuthors(): Promise<LibraryAuthor[]>;
	/** Every series with its book count; ids feed `LibraryBookQuery.series_id`. */
	listSeries(): Promise<LibrarySeries[]>;
	/**
	 * The library's full tag vocabulary with book counts (feeds tag
	 * autocomplete and the Tags page); ids feed `LibraryBookQuery.tag_id`.
	 */
	listTags(): Promise<LibraryTag[]>;
	/** Every publisher with its book count; ids feed `LibraryBookQuery.publisher_id`. */
	listPublishers(): Promise<LibraryPublisher[]>;
	sendToDevice(
		book: LibraryBook,
		deviceOptions: {
			type: TDeviceType;
		} & {
			type: "EXTERNAL_DRIVE";
			path: string;
		},
	): Promise<void>;
	updateBook(bookId: string, updates: BookUpdate): Promise<void>;
	updateAuthor(bookId: string, updates: AuthorUpdate): Promise<void>;
	deleteAuthor(authorId: string): Promise<void>;
	/**
	 * Deletes books from the library (all-or-nothing) and moves their folders
	 * to the system trash. Folders that could not be trashed are reported.
	 */
	deleteBooks(bookIds: string[]): Promise<DeleteBooksOutcome>;
	deleteBookIdentifier(bookId: string, identifierId: number): Promise<void>;
	upsertBookIdentifier(
		bookId: string,
		identifierId: number | null,
		label: string,
		value: string,
	): Promise<void>;

	/**
	 * Returns the path to the cover image for the book with the given ID.
	 *
	 * Only useful for Local libraries, required to be sync so that it can be
	 * used in the `src` attribute of an `<img>` tag or as the icon in a
	 * `startDrag` call.
	 * @param book_id Book to retrieve the cover for.
	 */
	getCoverPathForBook(book_id: LibraryBook["id"]): string | undefined;
	/**
	 * Returns an asset URL for the cover image for the book with the given ID.
	 *
	 * @param book_id Book to retrieve the cover for.
	 */
	getCoverUrlForBook(book_id: LibraryBook["id"]): string | undefined;

	/**
	 * Returns the absolute path for the default file for ID'ed book.
	 *
	 * Only useful for Local Libraries, required to be sync so that it can be
	 * used in the `startDrag` call.
	 * @param book_id Book to retrieve the file for.
	 */
	getDefaultFilePathForBook(book_id: LibraryBook["id"]): string | undefined;
}

export interface LocalConnectionOptions {
	connectionType: "local";
	libraryPath: string;
}
export interface RemoteConnectionOptions {
	connectionType: "remote";
	url: string;
}

export type Options = {
	libraryType: "calibre";
} & (LocalConnectionOptions | RemoteConnectionOptions);

/** A metadata result's cover ID expired; search again for a fresh one. */
export class CoverExpiredError extends Error {
	constructor(message = "This cover is no longer available — search again.") {
		super(message);
		this.name = "CoverExpiredError";
	}
}
