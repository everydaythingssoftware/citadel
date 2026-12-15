import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import type { PointerEvent, ReactNode, Ref } from "react";
import { PullDownButton } from "@/components/ui";
import {
	type FilterChipModel,
	type Verb,
	verbLabel,
	verbMenu,
} from "@/lib/filter-conditions";
import surface from "@/components/organisms/FilterMenu.module.css";
import styles from "./FilterChip.module.css";

export interface FilterChipViewProps {
	chip: FilterChipModel;
	phone: boolean;
	row?: boolean;
	dragging?: boolean;
	chipRef?: Ref<HTMLSpanElement>;
	onPointerDown?: (event: PointerEvent<HTMLSpanElement>) => void;
	onVerbChange: (verb: Verb) => void;
	onOpenValues: (button: HTMLButtonElement) => void;
	onRemove: () => void;
}

const RemoveGlyph = () => (
	<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
		<path
			d="m2 2 6 6M8 2 2 8"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
		/>
	</svg>
);

/**
 * A filter as a sentence: the field names it, the operator opens its choices,
 * the value opens its picker, and × removes it. Pure visual: data and
 * callbacks in.
 */
export const FilterChipView = ({
	chip,
	phone,
	row = false,
	dragging = false,
	chipRef,
	onPointerDown,
	onVerbChange,
	onOpenValues,
	onRemove,
}: FilterChipViewProps) => {
	const verbs = verbMenu(chip);
	const verb =
		verbs.length < 2 ? (
			<span className={styles.verbText}>{verbLabel(chip.verb)}</span>
		) : (
			<PullDownButton
				bare
				chevron={false}
				className={styles.part}
				label={verbLabel(chip.verb)}
				accessibleLabel={`${chip.fieldLabel} ${verbLabel(chip.verb)}: change`}
				menuLabel={`${chip.fieldLabel} operator`}
				items={() =>
					verbs.map((verb) => ({
						id: verb,
						label: verbLabel(verb),
						checked: verb === chip.verb,
						onSelect: () => {
							if (verb !== chip.verb) onVerbChange(verb);
						},
					}))
				}
			/>
		);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of a filter's parts, not a form's fieldset.
		<span
			ref={chipRef}
			role="group"
			aria-label={chip.label}
			className={clsx(styles.chip, dragging && styles.dragging)}
			data-row={row || undefined}
			data-phone={phone || undefined}
			data-dragging={dragging || undefined}
			onPointerDown={onPointerDown}
		>
			<span className={styles.verbText} data-part="field">
				{chip.fieldLabel}
			</span>
			{verb}
			<button
				type="button"
				className={styles.part}
				data-part="value"
				aria-haspopup="dialog"
				aria-label={`${chip.valueNames}: choose values`}
				title={chip.values.length > 1 ? chip.label : undefined}
				onClick={(event) => onOpenValues(event.currentTarget)}
			>
				<span className={styles.value}>{chip.valueLabel}</span>
			</button>
			<button
				type="button"
				className={styles.part}
				data-part="remove"
				aria-label={`Remove ${chip.label}`}
				onClick={onRemove}
			>
				<RemoveGlyph />
			</button>
		</span>
	);
};

export interface ChipPickerSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	onCloseAutoFocus: (event: Event) => void;
	children: ReactNode;
}

/** The phone's value picker: a sheet from the bottom edge. */
export const ChipPickerSheet = ({
	open,
	onOpenChange,
	title,
	description,
	onCloseAutoFocus,
	children,
}: ChipPickerSheetProps) => (
	<Dialog.Root open={open} onOpenChange={onOpenChange}>
		<Dialog.Portal>
			<Dialog.Overlay className={surface.scrim} />
			<Dialog.Content
				className={surface.sheet}
				onCloseAutoFocus={onCloseAutoFocus}
			>
				<div className={surface.sheetHeader}>
					<Dialog.Title className={surface.title}>{title}</Dialog.Title>
				</div>
				<Dialog.Description className={surface.hidden}>
					{description}
				</Dialog.Description>
				<div className={surface.sheetBody}>{children}</div>
				<div className={surface.sheetFooter}>
					<Dialog.Close asChild>
						<button type="button" className={surface.done}>
							Done
						</button>
					</Dialog.Close>
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
);

export interface ChipPickerPopoverProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	label: string;
	onCloseAutoFocus: (event: Event) => void;
	trigger: ReactNode;
	children: ReactNode;
}

/** The desktop value picker: a narrow popover anchored to the chip. */
export const ChipPickerPopover = ({
	open,
	onOpenChange,
	label,
	onCloseAutoFocus,
	trigger,
	children,
}: ChipPickerPopoverProps) => (
	<Popover.Root open={open} onOpenChange={onOpenChange}>
		<Popover.Anchor asChild>{trigger}</Popover.Anchor>
		<Popover.Portal>
			<Popover.Content
				className={surface.popover}
				data-narrow
				side="bottom"
				align="start"
				sideOffset={6}
				collisionPadding={12}
				aria-label={label}
				onCloseAutoFocus={onCloseAutoFocus}
			>
				{children}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
);
