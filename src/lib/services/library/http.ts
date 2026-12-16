import type { ClientOptions } from "openapi-fetch";
import type { CoverThumbnail, LibraryBook } from "@/bindings";
import { createCitadelHttpClient, errorBodyMessage } from "@/lib/api/client";
import {
	BookDeletion,
	CoverExpiredError,
	filterValuesRequest,
	type Library,
} from "./types";
import { createHttpUploads } from "./uploads-http";

const unsupported = async (): Promise<never> => {
	throw new Error("This isn't available in the browser");
};

/**
 * The message of a Citadel error body. Each other body, for example the HTML
 * page of a proxy, gives the status of the response.
 */
const failureMessage = (error: unknown, status: number): string =>
	errorBodyMessage(error, `Library request failed (${status})`);

const unwrap = async <T>(
	request: Promise<{
		data?: T;
		error?: unknown;
		response: Response;
	}>,
): Promise<T> => {
	const { data, error, response } = await request;
	if (error || !response.ok || data === undefined)
		throw new Error(failureMessage(error, response.status));
	return data;
};

/** For writes that answer 204 No Content, where openapi-fetch has no data. */
const succeed = async (
	request: Promise<{ error?: unknown; response: Response }>,
): Promise<void> => {
	const { error, response } = await request;
	if (error || !response.ok)
		throw new Error(failureMessage(error, response.status));
};

export const createHttpLibrary = (
	options: ClientOptions & { baseUrl: string },
	/** Whether the server opened its library for writing: editing and uploads. */
	{ writable = false }: { writable?: boolean } = {},
): Library => {
	const client = createCitadelHttpClient(options);
	const covers = new Map<string, string>();
	const assetUrl = (path: string): string =>
		new URL(path, options.baseUrl).toString();
	const rememberBook = (book: LibraryBook): LibraryBook => {
		const cover = book.cover_image;
		if (cover) covers.set(book.id, assetUrl(cover.url));
		else covers.delete(book.id);
		return {
			...book,
			cover_image: cover ? { ...cover, url: assetUrl(cover.url) } : null,
			file_list: book.file_list.map((file) =>
				"Remote" in file
					? { Remote: { ...file.Remote, url: assetUrl(file.Remote.url) } }
					: file,
			),
		};
	};
	const thumbnails = (items: CoverThumbnail[]): CoverThumbnail[] =>
		items.map((item) => ({ ...item, url: assetUrl(item.url) }));

	return {
		readOnly: !writable,
		bookDeletion: BookDeletion.permanent,
		uploads: writable
			? createHttpUploads(client, options.baseUrl, rememberBook)
			: undefined,
		queryBookFacets: (query) =>
			unwrap(client.POST("/api/v0/books/facets", { body: query })),
		listFilterValues: (query, field, search, limit, at) =>
			unwrap(
				client.POST("/api/v0/books/filter-values", {
					body: filterValuesRequest(query, field, search, limit, at),
				}),
			),
		listFilterFields: (query) =>
			unwrap(client.POST("/api/v0/books/filter-fields", { body: query })),
		queryBooks: async (query, queryOptions) => {
			const signal = queryOptions?.signal;
			if (query.limit !== null && query.limit <= 200) {
				const page = await unwrap(
					client.POST("/api/v0/books/query", { body: query, signal }),
				);
				return { ...page, items: page.items.map(rememberBook) };
			}

			const items: LibraryBook[] = [];
			const offset = query.offset ?? 0;
			const requestedLimit = query.limit ?? Number.POSITIVE_INFINITY;
			let total = 0;
			while (items.length < requestedLimit) {
				const page = await unwrap(
					client.POST("/api/v0/books/query", {
						body: {
							...query,
							limit: Math.min(200, requestedLimit - items.length),
							offset: offset + items.length,
						},
						signal,
					}),
				);
				total = page.total;
				items.push(...page.items.map(rememberBook));
				if (page.items.length === 0 || offset + items.length >= total) break;
			}
			return { items, total };
		},
		getBook: async (bookId) =>
			rememberBook(
				await unwrap(
					client.GET("/api/v0/books/{book_id}", {
						params: { path: { book_id: bookId } },
					}),
				),
			),
		listAuthors: () => unwrap(client.GET("/api/v0/authors")),
		listSeries: () => unwrap(client.GET("/api/v0/series")),
		listTags: () => unwrap(client.GET("/api/v0/tags")),
		listPublishers: () => unwrap(client.GET("/api/v0/publishers")),
		listCustomColumns: () => unwrap(client.GET("/api/v0/custom-columns")),
		getCustomValuesForBook: (bookId) =>
			unwrap(
				client.GET("/api/v0/books/{book_id}/custom-values", {
					params: { path: { book_id: bookId } },
				}),
			),
		ensureCoverThumbnails: async (bookIds) => {
			const result: CoverThumbnail[] = [];
			for (let start = 0; start < bookIds.length; start += 200) {
				result.push(
					...thumbnails(
						await unwrap(
							client.POST("/api/v0/covers/thumbnails", {
								body: { book_ids: bookIds.slice(start, start + 200) },
							}),
						),
					),
				);
			}
			return result;
		},
		listCoverThumbnails: async () =>
			thumbnails(await unwrap(client.GET("/api/v0/covers/thumbnails"))),
		// HTTP clients request thumbnails for visible pages, not the entire server library.
		warmCoverThumbnails: async () => [],
		getCoverUrlForBook: (id) => covers.get(id),
		getCoverPathForBook: () => undefined,
		getDefaultFilePathForBook: () => undefined,
		setCustomValue: (bookId, columnId, value) =>
			succeed(
				client.PUT("/api/v0/books/{book_id}/custom-values/{column_id}", {
					params: { path: { book_id: bookId, column_id: columnId } },
					body: { value },
				}),
			),
		addBookGenres: (bookId, genres) =>
			succeed(
				client.POST("/api/v0/books/{book_id}/genres", {
					params: { path: { book_id: bookId } },
					body: { genres },
				}),
			),
		setBookCoverFromMetadata: async (bookId, coverId) => {
			const { error, response } = await client.POST(
				"/api/v0/books/{book_id}/cover",
				{
					params: { path: { book_id: bookId } },
					body: { coverId },
				},
			);
			if (response.status === 410)
				throw new CoverExpiredError(
					errorBodyMessage(error, new CoverExpiredError().message),
				);
			if (error || !response.ok)
				throw new Error(failureMessage(error, response.status));
		},
		setBookCoverFromFile: async (bookId, image) => {
			const { error, response } = await client.PUT(
				"/api/v0/books/{book_id}/cover",
				{
					params: { path: { book_id: bookId } },
					body: image as unknown as number[],
					bodySerializer: (body) => body as unknown as Blob,
					headers: { "content-type": image.type || "application/octet-stream" },
				},
			);
			if (error || !response.ok)
				throw new Error(failureMessage(error, response.status));
		},
		createAuthors: (authors) =>
			unwrap(client.POST("/api/v0/authors", { body: { authors } })),
		// Devices and local files are on the desktop's side; a browser has no path to name.
		sendToDevice: unsupported,
		updateBook: (bookId, updates) =>
			succeed(
				client.PATCH("/api/v0/books/{book_id}", {
					params: { path: { book_id: bookId } },
					body: updates,
				}),
			),
		updateAuthor: (authorId, updates) =>
			succeed(
				client.PATCH("/api/v0/authors/{author_id}", {
					params: { path: { author_id: authorId } },
					body: updates,
				}),
			),
		deleteAuthor: (authorId) =>
			succeed(
				client.DELETE("/api/v0/authors/{author_id}", {
					params: { path: { author_id: authorId } },
				}),
			),
		deleteBooks: (bookIds) =>
			unwrap(
				client.POST("/api/v0/books/delete", { body: { book_ids: bookIds } }),
			),
		deleteBookIdentifier: (bookId, identifierId) =>
			succeed(
				client.DELETE("/api/v0/books/{book_id}/identifiers/{identifier_id}", {
					params: {
						path: { book_id: bookId, identifier_id: identifierId },
					},
				}),
			),
		upsertBookIdentifier: (bookId, identifierId, label, value) =>
			succeed(
				client.POST("/api/v0/books/{book_id}/identifiers", {
					params: { path: { book_id: bookId } },
					body: { label, value, existing_id: identifierId },
				}),
			),
	};
};
