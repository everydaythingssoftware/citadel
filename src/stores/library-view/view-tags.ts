import { create } from "zustand";
import type { ViewTag } from "@/lib/navigation/location";

interface ViewTagsState {
	/** The tags on the books the library page shows, most books first. */
	tags: ViewTag[];
	setTags: (tags: ViewTag[]) => void;
}

/**
 * The tags the library page's books carry, which the find field offers
 * when empty. The page sets them as its filters change and clears them
 * when it closes.
 */
export const useViewTags = create<ViewTagsState>((set) => ({
	tags: [],
	setTags: (tags) => set({ tags }),
}));
