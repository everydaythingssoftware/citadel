import { createRef } from "react";
import { create } from "zustand";

/**
 * The window's one search field. Pages that answer ⌘F or Escape in it
 * reach it here, since the frame, not the page, draws it.
 */
export const librarySearchInput = createRef<HTMLInputElement>();

/** The list pages the search field filters in place. */
export const LIST_SECTION = {
	authors: "authors",
	series: "series",
	tags: "tags",
	publishers: "publishers",
} as const;

export type ListSection = (typeof LIST_SECTION)[keyof typeof LIST_SECTION];

interface ListSearchState {
	terms: Record<ListSection, string>;
	setTerm: (section: ListSection, term: string) => void;
}

/** What the search field holds on each list page, kept per page. */
export const useListSearch = create<ListSearchState>((set) => ({
	terms: { authors: "", series: "", tags: "", publishers: "" },
	setTerm: (section, term) =>
		set((state) => ({ terms: { ...state.terms, [section]: term } })),
}));

export const listSectionFor = (pathname: string): ListSection | null => {
	const section = pathname.replace(/^\//, "");
	return section in LIST_SECTION ? (section as ListSection) : null;
};
