import { isDesktop } from "@/lib/platform/runtime";
import { tauriSources } from "./tauri";
import { webSources } from "./web";

export type {
	Feed,
	PreparedSourceFeed,
	ShelfSourceStatus,
	SourceConnection,
	SourceFeedRef,
	SourceId,
	SourceSnapshot,
	Sources,
} from "./types";

export const sources = isDesktop ? tauriSources : webSources;
