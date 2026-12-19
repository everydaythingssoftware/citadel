import { isDesktop } from "@/lib/platform/runtime";
import { tauriShelves } from "./tauri";
import { webShelves } from "./web";

export type {
	LegacyShelf,
	LegacyShelfImportReport,
	Shelves,
	ShelfWrite,
} from "./types";
export {
	legacyShelvesFromSmart,
	newShelfFromWrite,
	shelfUpdateFromWrite,
	smartShelfFromDto,
} from "./types";

export const shelves = isDesktop ? tauriShelves : webShelves;
