import type { RefObject } from "react";
import { useLibraryContentEdge } from "@/lib/hooks/use-content-inset";

/**
 * With no grid to set it, the page keeps the grid's content edge, so the
 * header doesn't jump when nothing matches.
 */
export const LibraryContentEdge = ({
	regionRef,
}: {
	regionRef: RefObject<HTMLElement | null>;
}) => {
	useLibraryContentEdge(regionRef);
	return null;
};
