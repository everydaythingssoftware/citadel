import { createContext, useContext } from "react";
import type { LibrarySearchModel } from "@/lib/hooks/use-library-search";
import { FRAME, type Frame } from "@/lib/platform/frame";

export interface FrameSlots {
	frame: Frame;
	/** Where a page's compact title goes in the Mac's toolbar, after Back. */
	toolbarTitle: HTMLElement | null;
	/** Where a page's own commands go at the Mac toolbar's trailing end. */
	toolbarActions: HTMLElement | null;
	/** The window's one find field, which each page puts in its find row. */
	search: LibrarySearchModel | null;
}

export const FrameContext = createContext<FrameSlots>({
	frame: FRAME.mac,
	toolbarTitle: null,
	toolbarActions: null,
	search: null,
});

export const useFrameSlots = (): FrameSlots => useContext(FrameContext);
