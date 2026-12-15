import { type PointerEvent, useEffect, useRef, useState } from "react";
import {
	registerChipDropTarget,
	startChipPointerDrag,
} from "@/lib/chip-pointer-drag";
import type { FilterChipModel } from "@/lib/filter-conditions";
import { type ChipDragSource, conditionFromChip } from "@/lib/filter-groups";
import type { BookFilters } from "@/lib/hooks/use-book-filters";
import { useValuePicker } from "@/lib/hooks/use-value-picker";
import {
	ChipPickerPopover,
	ChipPickerSheet,
	FilterChipView,
} from "./FilterChipView";
import { ValuePicker } from "./ValuePicker";

interface FilterChipProps {
	chip: FilterChipModel;
	filters: BookFilters;
	/** A phone: the picker is a sheet from the bottom edge. */
	phone: boolean;
	/** A row of the phone's applied list, not a capsule: × at its end. */
	row?: boolean;
}

/**
 * A filter chip wired to the page's filters: drags between groups, and
 * opens a value picker for the field.
 */
export const FilterChip = ({
	chip,
	filters,
	phone,
	row = false,
}: FilterChipProps) => {
	const [picking, setPicking] = useState(false);
	const [dragging, setDragging] = useState(false);
	const chipRef = useRef<HTMLSpanElement | null>(null);
	const draggable = !phone && !row;
	useEffect(() => {
		if (!draggable) return;
		return registerChipDropTarget(chipRef.current, {
			chipKey: chip.key,
			target: {
				kind: "chip",
				...(chip.path !== undefined ? { path: chip.path } : {}),
				condition: conditionFromChip(chip),
			},
		});
	}, [draggable, chip]);
	const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
		if (!draggable || chipRef.current === null) return;
		const source: ChipDragSource = {
			condition: conditionFromChip(chip),
			...(chip.path !== undefined ? { path: chip.path } : {}),
		};
		startChipPointerDrag({
			event,
			sourceEl: chipRef.current,
			sourceKey: chip.key,
			source,
			onDragChange: setDragging,
			onDrop: filters.dropChip,
		});
	};
	const opener = useRef<HTMLButtonElement | null>(null);
	const openValues = (button: HTMLButtonElement) => {
		opener.current = button;
		setPicking(true);
	};
	const returnFocus = (event: Event) => {
		event.preventDefault();
		opener.current?.focus();
	};
	const body = (
		<FilterChipView
			chip={chip}
			phone={phone}
			row={row}
			dragging={dragging}
			chipRef={chipRef}
			onPointerDown={draggable ? onPointerDown : undefined}
			onVerbChange={(verb) => filters.setVerb(chip, verb)}
			onOpenValues={openValues}
			onRemove={() => filters.remove(chip)}
		/>
	);
	const picker = <ChipPicker chip={chip} filters={filters} />;
	if (phone)
		return (
			<>
				{body}
				<ChipPickerSheet
					open={picking}
					onOpenChange={setPicking}
					title={chip.fieldLabel}
					description="Tick the values to filter by."
					onCloseAutoFocus={returnFocus}
				>
					{picker}
				</ChipPickerSheet>
			</>
		);
	return (
		<ChipPickerPopover
			open={picking}
			onOpenChange={setPicking}
			label={chip.fieldLabel}
			onCloseAutoFocus={returnFocus}
			trigger={body}
		>
			{picker}
		</ChipPickerPopover>
	);
};

/** Mounted as the picker opens, so it pins what is ticked then. */
const ChipPicker = ({
	chip,
	filters,
}: {
	chip: FilterChipModel;
	filters: BookFilters;
}) => {
	const picker = useValuePicker(filters, chip.field, chip.polarity, chip.path);
	return <ValuePicker picker={picker} />;
};
