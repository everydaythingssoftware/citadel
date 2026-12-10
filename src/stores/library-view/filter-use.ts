import { create } from "zustand";
import type { FilterUse } from "@/lib/filter-chips";

const FILTER_USE_KEY = "citadel.filterUse";

/** How often each filter has been turned on, per library, by filterKey. */
type FilterUseByLibrary = Record<string, Record<string, number>>;

const load = (): FilterUseByLibrary => {
	try {
		const parsed: unknown = JSON.parse(
			window.localStorage.getItem(FILTER_USE_KEY) ?? "{}",
		);
		if (typeof parsed !== "object" || parsed === null) return {};
		const byLibrary: FilterUseByLibrary = {};
		for (const [library, counts] of Object.entries(parsed)) {
			if (typeof counts !== "object" || counts === null) continue;
			byLibrary[library] = Object.fromEntries(
				Object.entries(counts).filter(
					(entry): entry is [string, number] =>
						typeof entry[1] === "number" && entry[1] > 0,
				),
			);
		}
		return byLibrary;
	} catch {
		return {};
	}
};

interface FilterUseState {
	byLibrary: FilterUseByLibrary;
	record: (libraryId: string, key: string) => void;
}

const NO_USE: FilterUse = {};

/**
 * Every filter turned on, counted for good on this computer, so the find
 * row can offer the one used most. Read when a page is visited, never
 * while it is being used: see rankFilters.
 */
export const useFilterUse = create<FilterUseState>((set, get) => ({
	byLibrary: typeof window === "undefined" ? {} : load(),
	record: (libraryId, key) => {
		const library = get().byLibrary[libraryId] ?? {};
		const byLibrary = {
			...get().byLibrary,
			[libraryId]: { ...library, [key]: (library[key] ?? 0) + 1 },
		};
		set({ byLibrary });
		try {
			window.localStorage.setItem(FILTER_USE_KEY, JSON.stringify(byLibrary));
		} catch {
			// Counting is a nicety: a full or blocked store loses nothing else.
		}
	},
}));

/** The counts for a library, as they stand now (not subscribed). */
export const filterUseNow = (libraryId: string | undefined): FilterUse =>
	libraryId === undefined
		? NO_USE
		: (useFilterUse.getState().byLibrary[libraryId] ?? NO_USE);
