import * as RadixTooltip from "@radix-ui/react-tooltip";
import type { ReactElement, ReactNode } from "react";
import { EXPLAINING_HINT_DELAY_MS, HINT_TIMINGS } from "@/lib/show-delay";
import styles from "./Tooltip.module.css";

export interface TooltipProviderProps {
	children: ReactNode;
}

/**
 * App-level provider (mounted once in App.tsx), so the warm window spans
 * every tooltip: one shown a moment ago lets the next show at once.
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
	/** It explains or confirms a click (`EXPLAINING_HINT_DELAY_MS`), not a name. */
	explains?: boolean;
}

export const Tooltip = ({
	label,
	children,
	explains = false,
}: TooltipProps) => (
	<RadixTooltip.Root
		delayDuration={explains ? EXPLAINING_HINT_DELAY_MS : undefined}
	>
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
