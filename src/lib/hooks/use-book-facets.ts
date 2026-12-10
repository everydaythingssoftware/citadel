import { useEffect, useState } from "react";
import type { LibraryBookFacets } from "@/bindings";
import {
	type BookGridFilter,
	serializeBookFilter,
} from "@/lib/book-page-cache";
import {
	useBookCache,
	useLibraryActions,
	useLibraryReady,
} from "@/stores/library/store";

/**
 * How many books each filter would leave on this page, refreshed as the
 * filters change and after edits. Keeps the last counts while new ones
 * come, so the chips never blank.
 */
export const useBookFacets = (
	filter: BookGridFilter | null,
): LibraryBookFacets | null => {
	const actions = useLibraryActions();
	const ready = useLibraryReady();
	const generation = useBookCache().generation;
	const [facets, setFacets] = useState<LibraryBookFacets | null>(null);
	const key = filter === null ? null : serializeBookFilter(filter);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for the filter; the generation for edits.
	useEffect(() => {
		if (!ready || filter === null) {
			setFacets(null);
			return;
		}
		let current = true;
		actions
			.queryBookFacets(filter)
			.then((next) => {
				if (current) setFacets(next);
			})
			.catch((error: unknown) => {
				console.error("Failed to count filters", error);
			});
		return () => {
			current = false;
		};
	}, [ready, key, generation, actions]);
	return facets;
};
