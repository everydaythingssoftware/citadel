import type {
	AuthorUpdate,
	BookCustomValue,
	BookEdit,
	BookUpdate,
	CoverThumbnail,
	CustomColumnDef,
	CustomValueDto,
	DeleteBooksOutcome,
	EditBooksOutcome,
	LibraryAuthor,
	LibraryBook,
	LibraryBookPage,
	LibraryBookQuery,
	LibraryPublisher,
	LibrarySeries,
	LibraryTag,
	NewAuthor,
} from "@/bindings";
import type { components } from "@/lib/api/schema.generated";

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
	queryBooks(query: LibraryBookQuery): Promise<LibraryBookPage>;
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
	/**
	 * Applies series, tag, language and publisher edits to several books in one
	 * transaction. Resolves with the undo edit of each book that changed.
	 * Rejects with `UnknownOutcomeError` when the server does not answer, or
	 * when the answer is a 502 or a 504. It rejects with the same error for a
	 * 503 that can come after the work started. In each of these cases, some
	 * books may have changed. Rejects with `EditTooLargeError` for a 413. Then
	 * no book changed.
	 */
	editBooks(edits: readonly BookEdit[]): Promise<EditBooksOutcome>;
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

/**
 * The server did not answer an edit in time. The edit can still commit
 * later.
 */
export class UnknownOutcomeError extends Error {
	constructor(options?: ErrorOptions) {
		super("No answer from the server. Some books may have changed.", options);
		this.name = "UnknownOutcomeError";
	}
}

/**
 * The server or a proxy refused an edit for its size, before any work. No
 * book changed.
 */
export class EditTooLargeError extends Error {
	constructor(options?: ErrorOptions) {
		super(
			"This edit is too large for the server. Select fewer books and try again.",
			options,
		);
		this.name = "EditTooLargeError";
	}
}
