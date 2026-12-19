import type { ClientOptions } from "openapi-fetch";
import { createCitadelHttpClient, errorBodyMessage } from "@/lib/api/client";
import type { Shelves } from "./types";
import {
	newShelfFromWrite,
	shelfUpdateFromWrite,
	smartShelfFromDto,
} from "./types";

const failureMessage = (error: unknown, status: number): string =>
	errorBodyMessage(error, `Shelf request failed (${status})`);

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

const succeed = async (
	request: Promise<{ error?: unknown; response: Response }>,
): Promise<void> => {
	const { error, response } = await request;
	if (error || !response.ok)
		throw new Error(failureMessage(error, response.status));
};

export const createWebShelves = (
	options: ClientOptions & { baseUrl: string },
): Shelves => {
	const client = createCitadelHttpClient(options);
	return {
		list: async () =>
			(await unwrap(client.GET("/api/v0/shelves"))).map(smartShelfFromDto),
		ensureDefault: async (_libraryId, shelf) => {
			const created = await unwrap(
				client.POST("/api/v0/shelves/default", {
					body: newShelfFromWrite(shelf),
				}),
			);
			return created === null ? null : smartShelfFromDto(created);
		},
		listForBook: async (_libraryId, bookId) =>
			unwrap(
				client.GET("/api/v0/shelves/by-book/{book_id}", {
					params: { path: { book_id: bookId } },
				}),
			),
		create: async (_libraryId, shelf) =>
			smartShelfFromDto(
				await unwrap(
					client.POST("/api/v0/shelves", {
						body: newShelfFromWrite(shelf),
					}),
				),
			),
		update: async (shelfId, shelf) =>
			smartShelfFromDto(
				await unwrap(
					client.PUT("/api/v0/shelves/{shelf_id}", {
						params: { path: { shelf_id: shelfId } },
						body: shelfUpdateFromWrite(shelf),
					}),
				),
			),
		rename: async (shelfId, name) =>
			smartShelfFromDto(
				await unwrap(
					client.PUT("/api/v0/shelves/{shelf_id}/name", {
						params: { path: { shelf_id: shelfId } },
						body: { name },
					}),
				),
			),
		delete: (shelfId) =>
			succeed(
				client.DELETE("/api/v0/shelves/{shelf_id}", {
					params: { path: { shelf_id: shelfId } },
				}),
			),
		reorder: (_libraryId, orderedIds) =>
			succeed(
				client.PUT("/api/v0/shelves/order", {
					body: { orderedIds },
				}),
			),
		importLegacy: async () => {
			throw new Error("Legacy shelf import is unavailable in the browser");
		},
	};
};

export const webShelves = createWebShelves({
	baseUrl: globalThis.location?.origin ?? "http://localhost",
	credentials: "same-origin",
});
