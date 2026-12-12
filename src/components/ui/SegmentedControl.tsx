import * as ToggleGroup from "@radix-ui/react-toggle-group";
import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./SegmentedControl.module.css";
import { Tooltip } from "./Tooltip";

export interface SegmentedControlItem<TValue extends string = string> {
	value: TValue;
	label: ReactNode;
	/** Names a segment whose label is an icon; shown as its tooltip too. */
	"aria-label"?: string;
	disabled?: boolean;
	/**
	 * Looks disabled but still takes hover and clicks, so it can say why: this
	 * text is its tooltip, and a click calls `onLockedClick` instead of selecting.
	 */
	lockedReason?: string;
}

export interface SegmentedControlProps<TValue extends string = string> {
	value: TValue;
	onChange: (value: TValue) => void;
	onLockedClick?: (value: TValue) => void;
	items: readonly SegmentedControlItem<TValue>[];
	"aria-label"?: string;
	/** Reads as unavailable as a whole, while a locked item says why. */
	dimmed?: boolean;
	className?: string;
	/**
	 * An arrow key checks the segment it moves to, as in a native radio
	 * group. For a view switch; leave it off where a change has consequences
	 * (settings), so moving focus doesn't commit one.
	 */
	selectOnFocus?: boolean;
}

export const SegmentedControl = <TValue extends string>({
	value,
	onChange,
	onLockedClick,
	items,
	"aria-label": ariaLabel,
	dimmed = false,
	className,
	selectOnFocus = false,
}: SegmentedControlProps<TValue>) => (
	<ToggleGroup.Root
		type="single"
		value={value}
		onValueChange={(next) => {
			// Radix emits "" when the active segment is clicked again, but
			// NSSegmentedControl select-one never deselects, so swallow it.
			const item = items.find((candidate) => candidate.value === next);
			if (!item) return;
			if (item.lockedReason) onLockedClick?.(item.value);
			else onChange(item.value);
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
					onFocus={
						selectOnFocus
							? () => {
									if (!item.lockedReason && item.value !== value)
										onChange(item.value);
								}
							: undefined
					}
				>
					{item.label}
				</ToggleGroup.Item>
			);
			const tooltip = item.lockedReason ?? item["aria-label"];
			return tooltip ? (
				<Tooltip
					key={item.value}
					label={tooltip}
					explains={Boolean(item.lockedReason)}
				>
					{segment}
				</Tooltip>
			) : (
				segment
			);
		})}
	</ToggleGroup.Root>
);
