import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import type { CoverThumbnail, LibraryBook } from "@/bindings";
import { BookCover } from "@/components/atoms/BookCover";
import { PullDownButton, Tooltip } from "@/components/ui";
import { formatAuthorList } from "@/lib/authors";
import { bookCoverProps } from "@/lib/covers/book-cover";
import type { MemberList } from "@/lib/hooks/use-shelf-members";
import {
	coverFan,
	MEMBER_CHIP,
	type MemberChipDrop,
	type MemberChipKind,
	type MemberRow,
	memberCount,
	memberVerb,
	otherMemberChip,
	PUT_BACK,
} from "@/lib/shelf-member-chips";
import { SHELF_DROP_ATTRIBUTE } from "@/lib/shelf-drop";
import surface from "@/components/organisms/FilterMenu.module.css";
import chipStyles from "./FilterChip.module.css";
import styles from "./ShelfBookChip.module.css";

const COPY = {
	[MEMBER_CHIP.included]: {
		title: "Books added by hand",
		removed: "Removed",
		clear: (count: string) => `Remove the ${count} added by hand`,
	},
	[MEMBER_CHIP.excluded]: {
		title: "Books left out",
		removed: PUT_BACK.done,
		clear: (count: string) => `${PUT_BACK.action} the ${count} left out`,
	},
} as const;

const sentenceCase = (text: string) =>
	text.charAt(0).toUpperCase() + text.slice(1);

export interface ShelfBookChipViewProps {
	kind: MemberChipKind;
	list: MemberList;
	hasRules: boolean;
	phone: boolean;
	drop?: MemberChipDrop;
	coverThumbs: ReadonlyMap<LibraryBook["id"], CoverThumbnail>;
	open: boolean;
	rows: readonly MemberRow<LibraryBook>[];
	onOpenChange: (open: boolean) => void;
	onOpenValues: (button: HTMLButtonElement) => void;
	onRemoveBook: (book: LibraryBook) => void;
	onUndoBook: (book: LibraryBook) => void;
	onClear: () => void;
	onMove?: () => void;
	onCloseAutoFocus: (event: Event) => void;
}

/**
 * A shelf's books added or left out by hand, as clean plain chips: "Book
 * is any of [covers] 3 books" and "Book is none of [cover] 1 book". Pure
 * visual: its list, its actions and its drop target come in as data and
 * callbacks.
 */
export const ShelfBookChipView = ({
	kind,
	list,
	hasRules,
	phone,
	drop,
	coverThumbs,
	open,
	rows,
	onOpenChange,
	onOpenValues,
	onRemoveBook,
	onUndoBook,
	onClear,
	onMove,
	onCloseAutoFocus,
}: ShelfBookChipViewProps) => {
	const verb = memberVerb(kind, hasRules);
	const dropProps =
		drop === undefined
			? {}
			: {
					[SHELF_DROP_ATTRIBUTE]: drop.key,
					"data-over": drop.over || undefined,
					"data-acknowledged": drop.acknowledged || undefined,
					onDragOver: drop.onDragOver,
					onDragLeave: drop.onDragLeave,
					onDrop: drop.onDrop,
				};
	if (list.count === 0 && !open) {
		if (drop === undefined || !drop.dragging) return null;
		return (
			<span className={styles.clause}>
				<span
					className={clsx(chipStyles.chip, styles.placeholder)}
					{...dropProps}
				>
					<span className={chipStyles.verbText} data-part="field">
						{verb}…
					</span>
				</span>
			</span>
		);
	}
	const count = memberCount(list.count);
	const label = `${verb} ${count}`;
	const chip = (
		// biome-ignore lint/a11y/useSemanticElements: a group of a clause's parts, not a form's fieldset.
		<span
			role="group"
			aria-label={label}
			className={clsx(chipStyles.chip, styles.chip)}
			{...dropProps}
		>
			{onMove === undefined ? (
				<span className={chipStyles.verbText} data-part="field">
					{verb}
				</span>
			) : (
				<PullDownButton
					bare
					chevron={false}
					className={chipStyles.part}
					data-part="field"
					label={verb}
					accessibleLabel={`${verb}: change`}
					menuLabel="Book list"
					items={() =>
						[kind, otherMemberChip(kind)]
							.sort((a) => (a === MEMBER_CHIP.included ? -1 : 1))
							.map((option) => ({
								id: option,
								label: sentenceCase(memberVerb(option, hasRules)),
								checked: option === kind,
								onSelect: () => {
									if (option !== kind) onMove();
								},
							}))
					}
				/>
			)}
			<button
				type="button"
				className={chipStyles.part}
				data-part="value"
				data-open={open || undefined}
				aria-haspopup="dialog"
				aria-label={`${count}: show`}
				onClick={(event) => onOpenValues(event.currentTarget)}
			>
				<CoverStack books={list.books} thumbs={coverThumbs} />
				<span className={chipStyles.value}>{count}</span>
			</button>
			<button
				type="button"
				className={chipStyles.part}
				data-part="remove"
				aria-label={COPY[kind].clear(count)}
				onClick={onClear}
			>
				<Cross />
			</button>
		</span>
	);
	// Focus starts on the surface, not its first ×, whose tooltip would
	// otherwise open with it; Tab reaches the rows from there.
	const focusSurface = (event: Event) => {
		event.preventDefault();
		if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
	};
	const clause = (body: ReactNode) => (
		<span className={styles.clause}>{body}</span>
	);
	if (phone)
		return clause(
			<>
				{chip}
				<Dialog.Root open={open} onOpenChange={onOpenChange}>
					<Dialog.Portal>
						<Dialog.Overlay className={surface.scrim} />
						<Dialog.Content
							className={surface.sheet}
							onOpenAutoFocus={focusSurface}
							onCloseAutoFocus={onCloseAutoFocus}
						>
							<div className={surface.sheetHeader}>
								<Dialog.Title className={surface.title}>
									{COPY[kind].title}
								</Dialog.Title>
							</div>
							<Dialog.Description className={surface.hidden}>
								{label}
							</Dialog.Description>
							<div className={surface.sheetBody}>
								<MemberRowsView
									kind={kind}
									rows={rows}
									thumbs={coverThumbs}
									onRemove={onRemoveBook}
									onUndo={onUndoBook}
									onShelf={onMove !== undefined}
								/>
							</div>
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
			</>,
		);
	return clause(
		<Popover.Root open={open} onOpenChange={onOpenChange}>
			<Popover.Anchor asChild>{chip}</Popover.Anchor>
			<Popover.Portal>
				<Popover.Content
					className={clsx(surface.popover, styles.popover)}
					side="bottom"
					align="start"
					sideOffset={6}
					collisionPadding={12}
					aria-label={COPY[kind].title}
					onOpenAutoFocus={focusSurface}
					onCloseAutoFocus={onCloseAutoFocus}
				>
					<MemberRowsView
						kind={kind}
						rows={rows}
						thumbs={coverThumbs}
						onRemove={onRemoveBook}
						onUndo={onUndoBook}
						onShelf={onMove !== undefined}
					/>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>,
	);
};

/** The first covers, fanned out small, as a hand holds books. */
export const CoverStack = ({
	books,
	thumbs,
}: {
	books: readonly LibraryBook[];
	thumbs: ReadonlyMap<LibraryBook["id"], CoverThumbnail>;
}) => {
	const fan = coverFan(books.length);
	if (fan.length === 0) return null;
	const last = fan[fan.length - 1];
	return (
		<span
			className={styles.stack}
			style={{ width: `${(last?.x ?? 0) + 15}px` }}
			aria-hidden="true"
		>
			{fan.map((cover, index) => {
				const book = books[index];
				if (book === undefined) return null;
				return (
					<span
						key={book.id}
						className={styles.stackCover}
						style={
							{
								left: `${cover.x + 1}px`,
								zIndex: cover.z,
								transform: `rotate(${cover.rotate}deg)`,
							} as CSSProperties
						}
					>
						<BookCover
							{...bookCoverProps(book, thumbs.get(book.id))}
							maxHeight={18}
						/>
					</span>
				);
			})}
		</span>
	);
};

export const MemberRowsView = ({
	kind,
	rows,
	thumbs,
	onRemove,
	onUndo,
	onShelf,
}: {
	kind: MemberChipKind;
	rows: readonly MemberRow<LibraryBook>[];
	thumbs: ReadonlyMap<LibraryBook["id"], CoverThumbnail>;
	onRemove: (book: LibraryBook) => void;
	onUndo: (book: LibraryBook) => void;
	/** The list is a shelf's, not a page's for now. */
	onShelf: boolean;
}) => (
	<ul className={styles.rows}>
		{rows.map((row) =>
			row.kind === "removed" ? (
				<li key={row.book.id} className={styles.row} data-removed>
					<span className={styles.removedText}>
						{COPY[kind].removed} {row.book.title}
					</span>
					<button
						type="button"
						className={styles.undo}
						onClick={() => onUndo(row.book)}
					>
						Undo
					</button>
				</li>
			) : (
				<li key={row.book.id} className={styles.row}>
					<span className={styles.rowCover}>
						<BookCover
							{...bookCoverProps(row.book, thumbs.get(row.book.id))}
							maxHeight={42}
						/>
					</span>
					<span className={styles.rowText}>
						<span className={styles.rowTitle}>{row.book.title}</span>
						{row.book.author_list.length > 0 && (
							<span className={styles.rowAuthor}>
								{formatAuthorList(row.book.author_list)}
							</span>
						)}
					</span>
					{kind === MEMBER_CHIP.included ? (
						<Tooltip label="Remove from shelf">
							<button
								type="button"
								className={styles.remove}
								aria-label={`Remove “${row.book.title}” from the shelf`}
								onClick={() => onRemove(row.book)}
							>
								<Cross />
							</button>
						</Tooltip>
					) : (
						<button
							type="button"
							className={styles.putBack}
							aria-label={`${PUT_BACK.action} “${row.book.title}”${onShelf ? " on the shelf" : ""}`}
							onClick={() => onRemove(row.book)}
						>
							{PUT_BACK.action}
						</button>
					)}
				</li>
			),
		)}
	</ul>
);

const Cross = () => (
	<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
		<path
			d="m2 2 6 6M8 2 2 8"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
		/>
	</svg>
);
