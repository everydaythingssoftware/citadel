import type { CSSProperties } from "react";
import {
	F7CheckmarkCircle,
	F7FolderBadgeMinus,
	F7FolderBadgePlus,
	F7MinusCircle,
	F7Pencil,
	F7Trash,
} from "@/components/icons/BulkGlyphs";
import { CloseGlyph } from "@/components/icons/CloseGlyph";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { Button, IconButton, PullDownButton, Tooltip } from "@/components/ui";
import { formatCount } from "@/lib/book-count";
import { BOOK_COMMAND } from "@/lib/book-menu";
import { type BulkItem, bulkMoreMenu } from "@/lib/bulk-actions";
import styles from "./BulkBar.module.css";

export interface BulkBarViewProps {
	/** Books selected, as the last-shown count while leaving. */
	count: number;
	/** Every action, drawn once out of sight on desktop to measure. */
	items: readonly BulkItem[];
	/** Actions in the open. */
	inline: readonly BulkItem[];
	/** Actions behind More. */
	folded: readonly BulkItem[];
	/** A phone: the count, compact icon actions, More if needed, and ×. */
	phone: boolean;
	/** On its way out: exit animation plays until onExited. */
	leaving: boolean;
	rightInset: number;
	barRef?: (element: HTMLDivElement | null) => void;
	measureRef?: (element: HTMLSpanElement | null) => void;
	onExited: () => void;
	onDeselect: () => void;
}

/**
 * With one book or more selected, a bar floats over the bottom of the
 * books, raised off them like a menu: how many, then what can be done to
 * all of them, each in plain words, and × to deselect (Escape too). On a
 * phone the actions are compact icons and the pill hugs them.
 */
export const BulkBarView = ({
	count,
	items,
	inline,
	folded,
	phone,
	leaving,
	rightInset,
	barRef,
	measureRef,
	onExited,
	onDeselect,
}: BulkBarViewProps) => (
	<div
		ref={barRef}
		className={styles.bar}
		style={{ "--bar-right-inset": `${rightInset}px` } as CSSProperties}
		data-phone={phone || undefined}
		role="toolbar"
		aria-label="Selected books"
		aria-hidden={leaving || undefined}
		inert={leaving || undefined}
		data-state={leaving ? "out" : "in"}
		onAnimationEnd={(event) => {
			if (event.target === event.currentTarget) onExited();
		}}
	>
		<span className={styles.count} aria-live="polite">
			{formatCount(count)} selected
		</span>
		<span className={styles.divider} aria-hidden="true" />
		<span className={styles.actions} data-bulk-actions>
			{inline.map((item) =>
				phone ? (
					<PhoneAction key={item.id} item={item} />
				) : (
					<BulkAction key={item.id} item={item} />
				),
			)}
			{folded.length > 0 && <MoreButton items={folded} />}
		</span>
		{!phone && (
			// Every action and More, drawn once out of sight, so the bar
			// knows how many fit.
			<span ref={measureRef} className={styles.measure} aria-hidden inert>
				{items.map((item) => (
					<BulkAction key={item.id} item={item} />
				))}
				<MoreButton items={[]} />
			</span>
		)}
		<span className={styles.divider} aria-hidden="true" />
		<Tooltip label="Deselect">
			<IconButton
				aria-label="Deselect"
				aria-keyshortcuts="Escape"
				className={styles.close}
				onClick={onDeselect}
			>
				<CloseGlyph />
			</IconButton>
		</Tooltip>
	</div>
);

const MoreButton = ({ items }: { items: readonly BulkItem[] }) => (
	<PullDownButton
		bare
		above
		chevron={false}
		label={<F7Ellipsis aria-hidden="true" width={18} height={18} />}
		accessibleLabel="More"
		tooltip="More"
		menuLabel="More"
		className={styles.iconAction}
		items={() => bulkMoreMenu(items)}
	/>
);

const BulkGlyph = ({ item }: { item: BulkItem }) => {
	if (item.id === BOOK_COMMAND.toggleFinished)
		return item.label === "Mark as unfinished" ? (
			<F7MinusCircle />
		) : (
			<F7CheckmarkCircle />
		);
	if (item.id === "add-to-shelf") return <F7FolderBadgePlus />;
	if (item.id === "remove-from-shelf") return <F7FolderBadgeMinus />;
	if (item.id === "bulk-edit") return <F7Pencil />;
	return item.kind === "button" && item.destructive ? (
		<F7Trash />
	) : (
		<F7Ellipsis width={18} height={18} />
	);
};

const PhoneAction = ({ item }: { item: BulkItem }) =>
	item.kind === "menu" ? (
		<PullDownButton
			bare
			above
			chevron={false}
			label={<BulkGlyph item={item} />}
			accessibleLabel={item.label}
			tooltip={item.label}
			menuLabel={item.menuLabel}
			disabled={item.disabled}
			className={styles.iconAction}
			items={item.items}
		/>
	) : (
		<Tooltip label={item.label}>
			<button
				type="button"
				className={styles.iconAction}
				aria-label={item.label}
				data-destructive={item.destructive || undefined}
				onClick={item.onSelect}
			>
				<BulkGlyph item={item} />
			</button>
		</Tooltip>
	);

const BulkAction = ({ item }: { item: BulkItem }) =>
	item.kind === "menu" ? (
		<PullDownButton
			bare
			above
			label={item.label}
			menuLabel={item.menuLabel}
			disabled={item.disabled}
			className={styles.action}
			items={item.items}
		/>
	) : (
		<Button
			variant="subtle"
			className={styles.action}
			data-destructive={item.destructive || undefined}
			onClick={item.onSelect}
		>
			{item.label}
		</Button>
	);
