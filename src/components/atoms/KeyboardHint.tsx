import type { ReactNode } from "react";
import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";

interface KeyboardHintProps {
	children: ReactNode;
}

/**
 * Keyboard hints only make sense where there is a keyboard: render the
 * shortcut and its decoration on fine pointers, and nothing on touch.
 */
export const KeyboardHint = ({ children }: KeyboardHintProps) => {
	const coarsePointer = useCoarsePointer();
	return coarsePointer ? null : <>{children}</>;
};
