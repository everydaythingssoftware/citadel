import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { type ReactNode, useState } from "react";
import { FluentFilter } from "@/components/icons/FluentGlyphs";
import { Button, Chip } from "@/components/ui";
import type { FilterSection, FilterToggle } from "@/lib/filter-chips";
import styles from "./FilterPopover.module.css";

interface FilterPopoverProps {
	sections: FilterSection[];
	/** How many filters are on: the button stays lit while any is. */
	on: number;
	/** Books the page shows with the filters as they are. */
	total: number | null;
	onToggle: (toggle: FilterToggle) => void;
	onClear: () => void;
	/** A phone: a sheet from the bottom, closed by Show N books. */
	phone: boolean;
}

const FilterButton = ({ on, ...props }: { on: number }) => (
	<button
		type="button"
		className={styles.button}
		data-active={on > 0 || undefined}
		aria-haspopup="dialog"
		{...props}
	>
		<span className={styles.glyph} aria-hidden="true">
			<FluentFilter />
		</span>
		Filter
		{on > 0 && <span className={styles.badge}>{on}</span>}
	</button>
);

/**
 * Filter: every filter as a chip with how many books it would leave,
 * applied as it is chosen. On a phone it is a sheet that closes with Show
 * N books, as Libby's does.
 */
export const FilterPopover = ({
	sections,
	on,
	total,
	onToggle,
	onClear,
	phone,
}: FilterPopoverProps) => {
	const [open, setOpen] = useState(false);
	const body = (
		<FilterSections sections={sections} onToggle={onToggle} rows={phone} />
	);
	if (phone)
		return (
			<Dialog.Root open={open} onOpenChange={setOpen}>
				<Dialog.Trigger asChild>
					<FilterButton on={on} />
				</Dialog.Trigger>
				<Dialog.Portal>
					<Dialog.Overlay className={styles.scrim} />
					<Dialog.Content className={styles.sheet}>
						<div className={styles.sheetHeader}>
							<Dialog.Title className={styles.title}>Filter</Dialog.Title>
							{on > 0 && (
								<Button variant="subtle" onClick={onClear}>
									Clear all
								</Button>
							)}
						</div>
						<Dialog.Description className={styles.hidden}>
							Choose what the page shows.
						</Dialog.Description>
						<div className={styles.sheetBody}>{body}</div>
						<div className={styles.sheetFooter}>
							<Button
								variant="primary"
								className={styles.show}
								onClick={() => setOpen(false)}
							>
								{total === null
									? "Show books"
									: `Show ${total.toLocaleString()} ${total === 1 ? "book" : "books"}`}
							</Button>
						</div>
					</Dialog.Content>
				</Dialog.Portal>
			</Dialog.Root>
		);
	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Trigger asChild>
				<FilterButton on={on} />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content
					className={styles.popover}
					side="bottom"
					align="start"
					sideOffset={8}
					collisionPadding={12}
					aria-label="Filter"
				>
					{body}
					{on > 0 && (
						<div className={styles.footer}>
							<Button variant="subtle" onClick={onClear}>
								Clear all
							</Button>
						</div>
					)}
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
};

const Check = () => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 14 14"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="m3 7.5 2.5 2.5L11 4.5"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

/**
 * Each section's filters: chips on the desktop; on the phone, rows of a
 * plain list, checked when on, as a phone's own settings lists are.
 */
const FilterSections = ({
	sections,
	onToggle,
	rows,
}: {
	sections: FilterSection[];
	onToggle: (toggle: FilterToggle) => void;
	rows: boolean;
}): ReactNode => (
	<div className={styles.sections}>
		{sections.map((section) => (
			// biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form's fieldset.
			<div
				key={section.heading}
				role="group"
				aria-label={section.heading}
				className={styles.section}
			>
				<div className={styles.heading} aria-hidden="true">
					{section.heading}
				</div>
				{rows ? (
					<div className={styles.rows}>
						{section.options.map((option) => (
							<button
								key={option.key}
								type="button"
								className={styles.row}
								aria-pressed={option.on}
								disabled={!option.on && option.count === 0}
								onClick={() => onToggle(option.toggle)}
							>
								<span className={styles.rowLabel}>{option.label}</span>
								{option.on ? (
									<Check />
								) : (
									option.count !== null && (
										<span className={styles.rowCount}>
											{option.count.toLocaleString()}
										</span>
									)
								)}
							</button>
						))}
					</div>
				) : (
					<div className={styles.chips}>
						{section.options.map((option) => (
							<Chip
								key={option.key}
								label={option.label}
								pressed={option.on}
								count={option.count ?? undefined}
								onToggle={() => onToggle(option.toggle)}
							/>
						))}
					</div>
				)}
			</div>
		))}
	</div>
);
