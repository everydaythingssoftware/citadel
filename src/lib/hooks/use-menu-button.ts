import { useCallback, useEffect, useRef, useState } from "react";
import type { ContextMenuEntry, ContextMenuState } from "@/lib/context-menu";
import {
	clickOpensMenu,
	keyOpensMenu,
	menuAnchorBelow,
} from "@/lib/menu-button";

export interface MenuButtonController {
	/** The open menu, for `<ContextMenu menu>`; null while closed. */
	menu: ContextMenuState | null;
	/** The button, where focus goes back to; pass to ContextMenu. */
	returnFocusRef: React.RefObject<HTMLElement | null>;
	close: () => void;
	/** Spread onto the button. */
	triggerProps: {
		"aria-haspopup": "menu";
		"aria-expanded": boolean;
		onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
		onClick: (event: React.MouseEvent<HTMLElement>) => void;
		onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
	};
}

/**
 * A button that pulls down a menu: the context menu, opened under the
 * button by a click, Return, Space or Down Arrow. The menu brings its own
 * keys, dismissal and return of focus (use-context-menu-surface); this adds
 * only the opening, and lets a click on the button close the menu it
 * opened.
 */
export const useMenuButton = (
	items: ContextMenuEntry[],
	label: string,
): MenuButtonController => {
	const [menu, setMenu] = useState<ContextMenuState | null>(null);
	const returnFocusRef = useRef<HTMLElement | null>(null);
	// The press that closed the menu, when it landed on the button: its
	// click must not open the menu again.
	const closingPressRef = useRef<Event | null>(null);

	const open = menu !== null;
	useEffect(() => {
		if (!open) return;
		// On the window, so it runs before the menu's own listener on the
		// document closes the menu.
		const onPointerDown = (event: PointerEvent) => {
			const button = returnFocusRef.current;
			closingPressRef.current =
				button !== null &&
				event.target instanceof Node &&
				button.contains(event.target)
					? event
					: null;
		};
		window.addEventListener("pointerdown", onPointerDown, true);
		return () => window.removeEventListener("pointerdown", onPointerDown, true);
	}, [open]);

	const openFrom = (button: HTMLElement) => {
		returnFocusRef.current = button;
		setMenu({
			...menuAnchorBelow(button.getBoundingClientRect()),
			items,
			label,
		});
	};

	return {
		menu,
		returnFocusRef,
		close: useCallback(() => setMenu(null), []),
		triggerProps: {
			"aria-haspopup": "menu",
			"aria-expanded": open,
			onPointerDown: (event) => {
				// A press of its own, not the one that closed the menu.
				if (event.nativeEvent !== closingPressRef.current)
					closingPressRef.current = null;
			},
			onClick: (event) => {
				const opens = clickOpensMenu(closingPressRef.current !== null);
				closingPressRef.current = null;
				if (opens) openFrom(event.currentTarget);
			},
			onKeyDown: (event) => {
				if (!keyOpensMenu(event)) return;
				event.preventDefault();
				openFrom(event.currentTarget);
			},
		},
	};
};
