import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import type { ReactNode } from "react";
import {
	KEYBOARD_SHORTCUT_SIZE,
	KeyboardShortcut,
} from "@/components/atoms/KeyboardShortcut";
import { RowAccessory, RowLabel } from "@/components/atoms/RowAccessory";
import { TablerLogout } from "@/components/icons/TablerLogout";
import { SettingsButton } from "@/components/molecules/SettingsButton";
import { UpdateNoticeRow } from "@/components/molecules/UpdateNoticeRow";
import { AddBookButton } from "@/components/organisms/AddBook";
import { RemoveLibraryDialog } from "@/components/organisms/RemoveLibraryDialog";
import {
	AlertDialog,
	ContextMenu,
	NoBreak,
	TextInput,
	Tooltip,
} from "@/components/ui";
import { safeAsyncEventHandler } from "@/lib/async";
import type { ContextMenuTarget } from "@/lib/hooks/use-context-menu";
import type { ShelfDelete } from "@/lib/hooks/use-shelf-actions";
import {
	type SidebarShelf,
	type SidebarViewModel,
	useSidebarModel,
} from "@/lib/hooks/use-sidebar-model";
import type { Option } from "@/lib/option";
import type { OperatingSystem } from "@/lib/platform/os";
import { formatChord } from "@/lib/app-shortcuts";
import { shelfPosition, sidebarItemDigit } from "@/lib/sidebar-navigation";
import { LibraryPicker } from "./LibraryPicker";
import styles from "./Sidebar.module.css";

interface ShortcutDigitProps {
	position: number;
	os: OperatingSystem;
}

/** An item's shortcut (⌘1, Ctrl+1), shown while Ctrl (⌘) is held. */
const ShortcutDigit = ({ position, os }: ShortcutDigitProps) => {
	const digit = sidebarItemDigit(position);
	return digit === null ? null : (
		<RowAccessory aria-hidden>
			<KeyboardShortcut
				label={formatChord(`mod+${digit}`, os)}
				size={KEYBOARD_SHORTCUT_SIZE.small}
			/>
		</RowAccessory>
	);
};

export const Sidebar = () => {
	const model = useSidebarModel();
	if (!model.isSome) return null;
	const {
		view,
		libraryPicker,
		libraryMenu,
		contextMenu,
		shelfDelete,
		removeLibrary,
	} = model.value;

	return (
		<>
			<SidebarView
				{...view}
				libraryHeader={
					libraryPicker ? (
						<LibraryPicker libraryMenu={libraryMenu} />
					) : (
						<LibraryHeading libraryMenu={libraryMenu} />
					)
				}
			/>
			<ContextMenu
				menu={contextMenu.menu}
				returnFocusRef={contextMenu.returnFocusRef}
				onClose={contextMenu.close}
			/>
			<DeleteShelfDialog shelfDelete={shelfDelete} />
			<RemoveLibraryDialog remove={removeLibrary} />
		</>
	);
};

/** With one library, its menu opens from the "Library" header itself. */
const LibraryHeading = ({
	libraryMenu,
}: {
	libraryMenu: Option<ContextMenuTarget>;
}) => (
	<h2 className={styles.sectionLabel}>
		{libraryMenu.isSome ? (
			<button
				type="button"
				className={styles.headingButton}
				aria-haspopup="menu"
				onClick={libraryMenu.value.onContextMenu}
				{...libraryMenu.value}
			>
				Library
			</button>
		) : (
			"Library"
		)}
	</h2>
);

export interface SidebarViewProps extends SidebarViewModel {
	/** The library picker, or the plain "Library" header. */
	libraryHeader: ReactNode;
}

export const SidebarView = ({
	libraryHeader,
	routes,
	shelves,
	onOpenShelf,
	onNewShelf,
	rename,
	updateNotice,
	showSettingsButton,
	settingsShowing,
	onOpenSettings,
	session,
	shortcutHints,
	shortcutOs,
}: SidebarViewProps) => {
	const footerBar = session !== null || showSettingsButton;
	return (
		<div className={styles.root}>
			<div className={clsx(styles.sections, "ctd-scroller")}>
				<AddBookButton className={styles.addBook} />
				<div className={styles.section}>
					{libraryHeader}
					{routes.map(({ id, path, label, active, onSelect }, position) => (
						<Link
							key={id}
							to={path}
							className={styles.navLink}
							data-active={active || undefined}
							onClick={onSelect}
						>
							<RowLabel>{label}</RowLabel>
							{shortcutHints && (
								<ShortcutDigit position={position} os={shortcutOs} />
							)}
						</Link>
					))}
				</div>
				<div className={styles.section}>
					<div className={styles.sectionHeader}>
						<h2 className={styles.sectionLabel}>Shelves</h2>
						<Tooltip label="Save as shelf…">
							<button
								type="button"
								className={styles.sectionAction}
								aria-label="Save as shelf…"
								onClick={onNewShelf}
							>
								<svg
									width="12"
									height="12"
									viewBox="0 0 12 12"
									fill="none"
									aria-hidden="true"
								>
									<path
										d="M6 1.5v9M1.5 6h9"
										stroke="currentColor"
										strokeWidth="1.4"
										strokeLinecap="round"
									/>
								</svg>
							</button>
						</Tooltip>
					</div>
					{shelves.map((row, index) => (
						<ShelfRow
							key={row.shelf.id}
							row={row}
							onOpen={() => onOpenShelf(row.shelf)}
							rename={rename}
							shortcutOs={shortcutOs}
							shortcutPosition={shortcutHints ? shelfPosition(index) : null}
						/>
					))}
				</div>
			</div>
			{(updateNotice.isSome || footerBar) && (
				<div className={styles.footer}>
					{updateNotice.isSome && (
						<UpdateNoticeRow
							title={updateNotice.value.title}
							onRestart={updateNotice.value.onRestart}
							menu={updateNotice.value.menu}
						/>
					)}
					{footerBar && (
						<div className={styles.footerBar}>
							{session && (
								<Tooltip label={`Signed in as ${session.username}`}>
									<button
										type="button"
										className={styles.signOut}
										onClick={safeAsyncEventHandler(session.signOut)}
									>
										<TablerLogout width={15} height={15} aria-hidden="true" />
										Sign out
									</button>
								</Tooltip>
							)}
							{showSettingsButton && (
								<SettingsButton
									active={settingsShowing}
									onClick={onOpenSettings}
									className={styles.settingsButton}
								/>
							)}
						</div>
					)}
				</div>
			)}
		</div>
	);
};

interface ShelfRowProps {
	row: SidebarShelf;
	onOpen: () => void;
	rename: SidebarViewModel["rename"];
	/** Its place in the sidebar while the shortcut digits show. */
	shortcutPosition: number | null;
	shortcutOs: OperatingSystem;
}

const ShelfRow = ({
	row: { shelf, active, keys },
	onOpen,
	rename,
	shortcutPosition,
	shortcutOs,
}: ShelfRowProps) => {
	const { editing } = rename;
	if (editing.isSome && editing.value.shelfId === shelf.id) {
		return (
			<TextInput
				value={editing.value.draft}
				error={editing.value.error}
				aria-label={`Shelf name for ${shelf.name}`}
				autoFocus
				onFocus={(event) => event.currentTarget.select()}
				className={styles.renameInput}
				onChange={(event) => rename.editRename(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						void rename.commitRename();
					} else if (event.key === "Escape") {
						rename.cancelRename();
					}
				}}
				onBlur={() => void rename.commitRename()}
			/>
		);
	}

	return (
		<button
			type="button"
			className={clsx(styles.navLink, styles.shelfNavLink)}
			data-active={active || undefined}
			onClick={onOpen}
			{...keys}
		>
			<RowLabel>{shelf.name}</RowLabel>
			{shortcutPosition !== null && (
				<ShortcutDigit position={shortcutPosition} os={shortcutOs} />
			)}
		</button>
	);
};

const DeleteShelfDialog = ({ shelfDelete }: { shelfDelete: ShelfDelete }) => {
	const { confirming } = shelfDelete;
	return (
		<AlertDialog
			open={confirming.isSome}
			onOpenChange={(open) => {
				if (!open) shelfDelete.cancelDelete();
			}}
			title={
				<>
					Delete shelf{" "}
					<NoBreak>“{confirming.isSome ? confirming.value.name : ""}”</NoBreak>?
				</>
			}
			description="Your books stay in the library."
			confirmLabel="Delete"
			destructive
			onConfirm={shelfDelete.confirmDelete}
		/>
	);
};
