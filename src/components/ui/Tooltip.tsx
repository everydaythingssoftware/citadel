import * as RadixTooltip from "@radix-ui/react-tooltip";
import type { ReactElement, ReactNode } from "react";
import { HINT_TIMINGS } from "@/lib/hint-timings";
import styles from "./Tooltip.module.css";

export interface TooltipProviderProps {
	children: ReactNode;
}

/**
 * App-level provider (mounted once in App.tsx). Sharing one provider lets
 * skipDelayDuration work: within a second of one tooltip hiding, the next
 * shows without waiting, as the shortcut hints do.
 */
export const TooltipProvider = ({ children }: TooltipProviderProps) => (
	<RadixTooltip.Provider
		delayDuration={HINT_TIMINGS.delayMs}
		skipDelayDuration={HINT_TIMINGS.warmMs}
	>
		{children}
	</RadixTooltip.Provider>
);

export interface TooltipProps {
	label: string;
	children: ReactElement;
	openDelay?: number;
}

export const Tooltip = ({
	label,
	children,
	openDelay = HINT_TIMINGS.delayMs,
}: TooltipProps) => (
	<RadixTooltip.Root delayDuration={openDelay}>
		{/* asChild: children must forward their ref to a DOM element. */}
		<RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
		<RadixTooltip.Portal>
			<RadixTooltip.Content
				className={styles.content}
				side="bottom"
				sideOffset={6}
			>
				{label}
			</RadixTooltip.Content>
		</RadixTooltip.Portal>
	</RadixTooltip.Root>
);
