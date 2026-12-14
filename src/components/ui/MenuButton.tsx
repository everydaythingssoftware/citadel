import clsx from "clsx";
import { forwardRef } from "react";
import type { ContextMenuEntry } from "@/lib/context-menu";
import { useMenuButton } from "@/lib/hooks/use-menu-button";
import { ContextMenu } from "./ContextMenu";
import styles from "./MenuButton.module.css";

export type MenuButtonProps = Omit<
	React.ButtonHTMLAttributes<HTMLButtonElement>,
	"type" | "onClick" | "onKeyDown" | "onPointerDown"
> & {
	/** The menu's items, in title case; one that opens a dialog ends in "…". */
	items: ContextMenuEntry[];
	/** The menu's accessible name, e.g. "Shelf changes". */
	menuLabel: string;
};

/**
 * A quiet pull-down button: its label, a chevron, and the app's menu under
 * it. Opens on a click, Return, Space or Down Arrow; the menu is the same
 * one a right-click shows (ContextMenu), so it looks and behaves alike:
 * arrows and type-ahead move through it, Escape or a click elsewhere
 * closes it, and focus comes back to the button.
 */
export const MenuButton = forwardRef<HTMLButtonElement, MenuButtonProps>(
	({ items, menuLabel, className, children, ...rest }, ref) => {
		const button = useMenuButton(items, menuLabel);
		return (
			<>
				<button
					ref={ref}
					type="button"
					className={clsx(styles.button, className)}
					{...rest}
					{...button.triggerProps}
				>
					{children}
					<svg
						className={styles.chevron}
						width="8"
						height="5"
						viewBox="0 0 8 5"
						fill="none"
						aria-hidden="true"
					>
						<path
							d="M1 1l3 3 3-3"
							stroke="currentColor"
							strokeWidth="1.4"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
				</button>
				<ContextMenu
					menu={button.menu}
					returnFocusRef={button.returnFocusRef}
					onClose={button.close}
				/>
			</>
		);
	},
);

MenuButton.displayName = "MenuButton";
