import { useContext } from "react";
import { createPortal } from "react-dom";
import { KeyboardHint } from "@/components/atoms/KeyboardHint";
import type { ContextMenuEntry, ContextMenuState } from "@/lib/context-menu";
import { isMenuItem } from "@/lib/context-menu";
import {
	MENU_SURFACE_ATTRIBUTE,
	useContextMenuSurface,
} from "@/lib/hooks/use-context-menu-surface";
import styles from "./ContextMenu.module.css";
import { OverlayPortalContext, POPOVER_ATTRIBUTE } from "./popover-interop";

export type { ContextMenuEntry, ContextMenuState };

export interface ContextMenuProps {
	menu: ContextMenuState | null;
	/** Element focus returns to on Escape or item select (not outside-click). */
	returnFocusRef?: React.RefObject<HTMLElement | null>;
	/** Its own trigger: presses there don't count as outside clicks. */
	triggerRef?: React.RefObject<HTMLElement | null>;
	onClose: () => void;
	/** Set on a submenu: the left arrow goes back to its menu. */
	onBack?: () => void;
}

/**
 * A right-click menu, platform-adaptive through `data-platform`: the glass
 * NSMenu look on macOS, a plain opaque one elsewhere. Items are title case;
 * groups are split by separators; one that opens a dialog ends in "…".
 * Body portal with POPOVER_ATTRIBUTE, so dialogs don't treat clicks in it
 * as outside clicks.
 */
export const ContextMenu = ({
	menu,
	returnFocusRef,
	triggerRef,
	onClose,
	onBack,
}: ContextMenuProps) => {
	const portalContainer = useContext(OverlayPortalContext) ?? document.body;
	const surface = useContextMenuSurface({
		menu,
		returnFocusRef,
		triggerRef,
		onClose,
		onBack,
	});
	const { shown, entries, highlighted, position } = surface;
	if (!shown) return null;

	// Items line up behind a checkmark column once any item can show one.
	const hasChecks = entries.some(
		(entry) => isMenuItem(entry) && entry.checked !== undefined,
	);
	const highlightedEntry =
		highlighted === null ? undefined : entries[highlighted];

	return createPortal(
		<>
			<div
				ref={surface.menuRef}
				role="menu"
				aria-label={shown.label}
				aria-activedescendant={
					highlightedEntry ? surface.itemDomId(highlightedEntry) : undefined
				}
				tabIndex={-1}
				className={styles.menu}
				data-closing={surface.closing || undefined}
				{...{ [POPOVER_ATTRIBUTE]: "", [MENU_SURFACE_ATTRIBUTE]: "" }}
				style={{
					left: position?.left ?? -9999,
					top: position?.top ?? -9999,
					visibility: position ? undefined : "hidden",
				}}
				onKeyDown={surface.onMenuKeyDown}
				onPointerLeave={surface.onMenuPointerLeave}
				onContextMenu={(event) => event.preventDefault()}
			>
				{entries.map((entry, index) =>
					isMenuItem(entry) ? (
						// Never focused itself: the menu keeps focus and points here
						// with aria-activedescendant.
						<button
							key={entry.id}
							type="button"
							tabIndex={-1}
							id={surface.itemDomId(entry)}
							{...(entry.checked === undefined
								? { role: "menuitem" }
								: {
										role: entry.toggle ? "menuitemcheckbox" : "menuitemradio",
										"aria-checked": entry.checked,
									})}
							aria-disabled={entry.disabled || undefined}
							aria-haspopup={entry.submenu !== undefined ? "menu" : undefined}
							aria-expanded={
								entry.submenu !== undefined
									? surface.submenuIndex === index
									: undefined
							}
							aria-keyshortcuts={entry.keyShortcuts}
							className={styles.item}
							data-highlighted={index === highlighted || undefined}
							data-destructive={entry.destructive || undefined}
							onPointerMove={() => surface.onItemPointerMove(index)}
							onClick={() => surface.activate(index)}
						>
							{hasChecks && (
								<span className={styles.check} aria-hidden="true">
									{entry.checked ? "✓" : ""}
								</span>
							)}
							<span className={styles.label}>{entry.label}</span>
							{entry.shortcut && (
								<KeyboardHint>
									<span className={styles.shortcut} aria-hidden="true">
										{entry.shortcut}
									</span>
								</KeyboardHint>
							)}
							{entry.submenu !== undefined && (
								<span className={styles.submenuChevron} aria-hidden="true">
									<SubmenuChevron />
								</span>
							)}
						</button>
					) : entry.type === "header" ? (
						<div key={entry.id} role="presentation" className={styles.header}>
							{entry.label}
						</div>
					) : (
						<hr key={entry.id} className={styles.separator} />
					),
				)}
			</div>
			{surface.submenu !== null && (
				<ContextMenu
					menu={surface.submenu}
					returnFocusRef={returnFocusRef}
					triggerRef={triggerRef}
					onClose={onClose}
					onBack={surface.closeSubmenu}
				/>
			)}
		</>,
		portalContainer,
	);
};

const SubmenuChevron = () => (
	<svg width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden="true">
		<path
			d="m3.5 1.5 3.5 3.5-3.5 3.5"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
