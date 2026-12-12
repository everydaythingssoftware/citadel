import * as ToggleGroup from "@radix-ui/react-toggle-group";
import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./SegmentedControl.module.css";
import { Tooltip } from "./Tooltip";

export interface SegmentedControlItem {
	value: string;
	label: ReactNode;
	"aria-label"?: string;
	/** Shown on hover; for a segment whose label is an icon. */
	tooltip?: string;
	disabled?: boolean;
	/**
	 * Looks disabled but still takes hover and clicks, so it can say why: this
	 * text is its tooltip, and a click calls `onLockedClick` instead of selecting.
	 */
	lockedReason?: string;
}

export interface SegmentedControlProps {
	value: string;
	onChange: (value: string) => void;
	onLockedClick?: (value: string) => void;
	items: SegmentedControlItem[];
	"aria-label"?: string;
	/** Reads as unavailable as a whole, while a locked item says why. */
	dimmed?: boolean;
	className?: string;
}

export const SegmentedControl = ({
	value,
	onChange,
	onLockedClick,
	items,
	"aria-label": ariaLabel,
	dimmed = false,
	className,
}: SegmentedControlProps) => (
	<ToggleGroup.Root
		type="single"
		value={value}
		onValueChange={(next) => {
			// Radix emits "" when the active segment is clicked again, but
			// NSSegmentedControl select-one never deselects, so swallow it.
			if (!next) return;
			if (items.some((item) => item.value === next && item.lockedReason)) {
				onLockedClick?.(next);
				return;
			}
			onChange(next);
		}}
		aria-label={ariaLabel}
		data-dimmed={dimmed ? "" : undefined}
		className={clsx(styles.root, className)}
	>
		{items.map((item) => {
			const segment = (
				<ToggleGroup.Item
					key={item.value}
					value={item.value}
					aria-label={item["aria-label"]}
					aria-disabled={item.lockedReason ? true : undefined}
					data-locked={item.lockedReason ? "" : undefined}
					disabled={item.disabled}
					className={styles.item}
					// Screen readers call the segments radio buttons, and an arrow
					// key checks the radio it moves to, as in a native radio group.
					onFocus={() => {
						if (!item.lockedReason && item.value !== value)
							onChange(item.value);
					}}
				>
					{item.label}
				</ToggleGroup.Item>
			);
			const tooltip = item.lockedReason ?? item.tooltip;
			return tooltip ? (
				<Tooltip
					key={item.value}
					label={tooltip}
					// Why a segment is locked answers a click, so it comes quickly; a
					// segment's name waits like the shortcut hints do.
					openDelay={item.lockedReason ? 200 : undefined}
				>
					{segment}
				</Tooltip>
			) : (
				segment
			);
		})}
	</ToggleGroup.Root>
);
