import type { ClientOptions } from "openapi-fetch";
import { createCitadelHttpClient, errorBodyMessage } from "@/lib/api/client";
import type { Sources } from "./types";

const failureMessage = (error: unknown, status: number): string =>
	errorBodyMessage(error, `Source request failed (${status})`);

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

export const createWebSources = (
	options: ClientOptions & { baseUrl: string },
): Sources => {
	const client = createCitadelHttpClient(options);
	return {
		connections: async () => unwrap(client.GET("/api/v0/sources/connections")),
		feeds: async (source) =>
			unwrap(
				client.GET("/api/v0/sources/{source}/feeds", {
					params: { path: { source } },
				}),
			),
		prepareFeed: async (source, feedId) =>
			unwrap(
				client.POST("/api/v0/sources/{source}/feeds/{feed_id}/prepare", {
					params: { path: { source, feed_id: feedId } },
				}),
			),
		shelfSources: async (shelfId) =>
			unwrap(
				client.GET("/api/v0/shelves/{shelf_id}/sources", {
					params: { path: { shelf_id: shelfId } },
				}),
			),
		addToShelf: async (shelfId, source, feedId) =>
			unwrap(
				client.POST("/api/v0/shelves/{shelf_id}/sources", {
					params: { path: { shelf_id: shelfId } },
					body: { source, feedId },
				}),
			),
		copyToShelf: async (fromShelfId, toShelfId) =>
			unwrap(
				client.POST("/api/v0/shelves/{shelf_id}/sources/copy", {
					params: { path: { shelf_id: toShelfId } },
					body: { fromShelfId },
				}),
			),
		removeFromShelf: (shelfId, source, feedId) =>
			succeed(
				client.DELETE("/api/v0/shelves/{shelf_id}/sources/{source}/{feed_id}", {
					params: {
						path: { shelf_id: shelfId, source, feed_id: feedId },
					},
				}),
			),
		refresh: async (source, feedId) =>
			unwrap(
				client.POST("/api/v0/sources/{source}/feeds/{feed_id}/refresh", {
					params: { path: { source, feed_id: feedId } },
				}),
			),
	};
};

export const webSources = createWebSources({
	baseUrl: globalThis.location?.origin ?? "http://localhost",
	credentials: "same-origin",
});
