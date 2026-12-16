import type { ClientOptions } from "openapi-fetch";
import { createCitadelHttpClient, errorBodyMessage } from "@/lib/api/client";
import { CREDENTIAL_HOME, type MetadataService } from "./types";

/**
 * The message of a Citadel error body. Each other body, for example the HTML
 * page of a proxy, gives the status of the response.
 */
const failureMessage = (error: unknown, status: number): string =>
	errorBodyMessage(error, `Metadata request failed (${status})`);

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

/** Lookups run on the serving Citadel server with the user's own credentials. */
export const createWebMetadataService = (
	options: ClientOptions & { baseUrl: string },
): MetadataService => {
	const client = createCitadelHttpClient(options);
	return {
		credentials: CREDENTIAL_HOME.server,
		search: (provider, q) =>
			unwrap(
				client.GET("/api/v0/metadata/search", {
					params: { query: { provider, q } },
				}),
			),
		byIsbn: (provider, isbn) =>
			unwrap(
				client.GET("/api/v0/metadata/isbn/{isbn}", {
					params: { path: { isbn }, query: { provider } },
				}),
			),
		test: async (provider) => {
			try {
				const status = await unwrap(
					client.POST("/api/v0/metadata/providers/{provider}/test", {
						params: { path: { provider } },
					}),
				);
				return { ok: status.is_valid, message: status.message };
			} catch (error) {
				return {
					ok: false,
					message: error instanceof Error ? error.message : String(error),
				};
			}
		},
		coverPreviewUrl: (coverId) =>
			new URL(
				`/api/v0/metadata/covers/${encodeURIComponent(coverId)}/preview`,
				options.baseUrl,
			).toString(),
		prefetchCover: async (coverId) => {
			const { error, response } = await client.POST(
				"/api/v0/metadata/covers/{cover_id}/prefetch",
				{ params: { path: { cover_id: coverId } } },
			);
			if (error || !response.ok)
				throw new Error(failureMessage(error, response.status));
		},
		availability: async () =>
			(await unwrap(client.GET("/api/v0/metadata/providers"))).map((info) => ({
				provider: info.provider,
				available: info.available,
				reason: info.unavailableReason ?? null,
			})),
	};
};

export const webMetadataService = createWebMetadataService({
	baseUrl: globalThis.location?.origin ?? "http://localhost",
	credentials: "same-origin",
});
