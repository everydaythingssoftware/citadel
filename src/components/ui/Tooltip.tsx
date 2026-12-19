import * as RadixTooltip from "@radix-ui/react-tooltip";
import {
	cloneElement,
	type MouseEvent,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	isValidElement,
	useState,
} from "react";
import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";
import { EXPLAINING_HINT_DELAY_MS, HINT_TIMINGS } from "@/lib/show-delay";
import styles from "./Tooltip.module.css";

export interface TooltipProviderProps {
	children: ReactNode;
}

/**
 * App-level provider (mounted once in App.tsx). The warm window is zero, so
 * every tooltip waits its full delay instead of flashing after a sibling.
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
	/** Keeps the tooltip closed (e.g., while a menu owns focus or just closed). */
	disabled?: boolean;
}

interface TooltipTriggerProps {
	onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
	onClick?: (event: MouseEvent<HTMLElement>) => void;
}

export const Tooltip = ({
	label,
	children,
	explains = false,
	disabled = false,
}: TooltipProps) => {
	const coarsePointer = useCoarsePointer();
	const [open, setOpen] = useState(false);
	if (coarsePointer) return children;
	const isOpen = !disabled && open;
	const child = isValidElement<TooltipTriggerProps>(children)
		? cloneElement(children, {
				onPointerDown: (event: PointerEvent<HTMLElement>) => {
					children.props.onPointerDown?.(event);
					setOpen(false);
				},
				onClick: (event: MouseEvent<HTMLElement>) => {
					children.props.onClick?.(event);
					setOpen(false);
				},
			})
		: children;
	return (
		<RadixTooltip.Root
			open={isOpen}
			onOpenChange={(next) => {
				if (disabled && next) return;
				setOpen(next);
			}}
			delayDuration={explains ? EXPLAINING_HINT_DELAY_MS : undefined}
		>
			{/* asChild: children must forward their ref to a DOM element. */}
			<RadixTooltip.Trigger asChild>{child}</RadixTooltip.Trigger>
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
};
