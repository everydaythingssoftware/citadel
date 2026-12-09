import { createContext, useContext } from "react";
import { FRAME, type Frame } from "@/lib/platform/frame";

export interface FrameSlots {
	frame: Frame;
	/** Where a page's view controls go in the Mac's toolbar. */
	toolbarItems: HTMLElement | null;
	/** Where a page's title goes in the Mac's toolbar, after Back. */
	toolbarTitle: HTMLElement | null;
}

export const FrameContext = createContext<FrameSlots>({
	frame: FRAME.mac,
	toolbarItems: null,
	toolbarTitle: null,
});

export const useFrameSlots = (): FrameSlots => useContext(FrameContext);
