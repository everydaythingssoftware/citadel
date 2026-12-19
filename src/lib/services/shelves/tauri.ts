import { commands } from "@/bindings";
import type { Shelves } from "./types";
import {
	newShelfFromWrite,
	shelfUpdateFromWrite,
	smartShelfFromDto,
} from "./types";

const unwrap = <T>(
	result: { status: "ok"; data: T } | { status: "error"; error: string },
): T => {
	if (result.status === "error") throw new Error(result.error);
	return result.data;
};

export const tauriShelves: Shelves = {
	list: async (libraryId) =>
		unwrap(await commands.clbQueryShelves(libraryId)).map(smartShelfFromDto),
	ensureDefault: async (libraryId, shelf) => {
		const created = unwrap(
			await commands.clbCmdEnsureDefaultShelf(
				libraryId,
				newShelfFromWrite(shelf),
			),
		);
		return created === null ? null : smartShelfFromDto(created);
	},
	listForBook: async (libraryId, bookId) =>
		unwrap(await commands.clbQueryBookShelves(libraryId, bookId)),
	create: async (libraryId, shelf) =>
		smartShelfFromDto(
			unwrap(
				await commands.clbCmdCreateShelf(libraryId, newShelfFromWrite(shelf)),
			),
		),
	update: async (shelfId, shelf) =>
		smartShelfFromDto(
			unwrap(
				await commands.clbCmdUpdateShelf(shelfId, shelfUpdateFromWrite(shelf)),
			),
		),
	rename: async (shelfId, name) =>
		smartShelfFromDto(unwrap(await commands.clbCmdRenameShelf(shelfId, name))),
	delete: async (shelfId) => {
		unwrap(await commands.clbCmdDeleteShelf(shelfId));
	},
	reorder: async (libraryId, orderedIds) => {
		unwrap(await commands.clbCmdReorderShelves(libraryId, orderedIds));
	},
	importLegacy: async (entries) =>
		unwrap(await commands.clbCmdImportLegacyShelves([...entries])),
};
