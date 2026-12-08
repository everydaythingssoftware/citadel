import { createContext, useContext } from "react";
import { FRAME, type Frame } from "@/lib/platform/frame";

export interface FrameSlots {
	frame: Frame;
	/** Where a page's view controls go in the Mac's toolbar. */
	toolbarItems: HTMLElement | null;
}

export const FrameContext = createContext<FrameSlots>({
	frame: FRAME.mac,
	toolbarItems: null,
});

export const useFrameSlots = (): FrameSlots => useContext(FrameContext);
