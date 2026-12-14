/**
 * The pure half of a pull-down menu button (components/ui/MenuButton.tsx):
 * where its menu opens and which presses open it. The menu itself is the
 * context menu's (lib/context-menu.ts).
 */

/** The gap between the button and its menu. */
const MENU_GAP = 4;

/**
 * Where the menu opens: under the button, from its leading edge. The menu
 * then keeps itself on screen (`placeMenu`).
 */
export const menuAnchorBelow = (rect: {
	left: number;
	bottom: number;
}): { x: number; y: number } => ({
	x: rect.left,
	y: rect.bottom + MENU_GAP,
});

interface MenuButtonKey {
	key: string;
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
}

/**
 * Whether a key pressed on the button opens its menu: Down Arrow, as on a
 * macOS pop-up button. Return and Space click the button, which opens it
 * too, so they are not listed here.
 */
export const keyOpensMenu = (event: MenuButtonKey): boolean =>
	event.key === "ArrowDown" &&
	!event.altKey &&
	!event.ctrlKey &&
	!event.metaKey &&
	!event.shiftKey;

/**
 * Whether a click on the button opens its menu. A click whose press landed
 * on the button while the menu was open has already closed it (any press
 * outside a menu does): opening again would make the button unable to
 * close its own menu.
 */
export const clickOpensMenu = (pressClosedMenu: boolean): boolean =>
	!pressClosedMenu;
