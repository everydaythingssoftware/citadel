import { commands } from "@/bindings";
import type { Sources } from "./types";

const unwrap = <T>(
	result: { status: "ok"; data: T } | { status: "error"; error: string },
): T => {
	if (result.status === "error") throw new Error(result.error);
	return result.data;
};

export const tauriSources: Sources = {
	connections: async () => unwrap(await commands.clbQuerySourceConnections()),
	feeds: async (source) => unwrap(await commands.clbQuerySourceFeeds(source)),
	prepareFeed: async (source, feedId) =>
		unwrap(await commands.clbCmdPrepareSourceFeed(source, feedId)),
	shelfSources: async (shelfId) =>
		unwrap(await commands.clbQueryShelfSources(shelfId)),
	addToShelf: async (shelfId, source, feedId) =>
		unwrap(await commands.clbCmdAddShelfSource(shelfId, source, feedId)),
	copyToShelf: async (fromShelfId, toShelfId) =>
		unwrap(await commands.clbCmdCopyShelfSources(fromShelfId, toShelfId)),
	removeFromShelf: async (shelfId, source, feedId) => {
		unwrap(await commands.clbCmdRemoveShelfSource(shelfId, source, feedId));
	},
	refresh: async (source, feedId) =>
		unwrap(await commands.clbCmdRefreshShelfSource(source, feedId)),
};
