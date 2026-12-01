import { useEffect, useState } from "react";
import { useShowDelay } from "@/lib/hooks/use-show-delay";
import {
	continuesHintHold,
	endsHintHold,
	type HintModifier,
	type ModifierKeyEvent,
	startsHintHold,
} from "@/lib/sidebar-navigation";

/**
 * The modifier held alone for half a second shows the digits; pressed again
 * within a second of them hiding, it shows them at once.
 */
const HINT_TIMINGS = { delayMs: 500, warmMs: 1000 } as const;

const asModifierEvent = (event: KeyboardEvent): ModifierKeyEvent => ({
	key: event.key,
	code: event.code,
	repeat: event.repeat,
	ctrlKey: event.ctrlKey,
	metaKey: event.metaKey,
	altKey: event.altKey,
	shiftKey: event.shiftKey,
	target: event.target as ModifierKeyEvent["target"],
});

/**
 * Whether the sidebar shows its shortcut digits: once `modifier` (Ctrl, ⌘
 * on the Mac) has been held alone for half a second (at once if they
 * showed a moment ago), outside a field and
 * with no pointer button down. They stay up across the chords that walk the
 * sidebar (Ctrl+Page Up/Down, Ctrl+Tab, ⌘/Ctrl+digit); any other key (a
 * chord such as Ctrl+C), the modifier's release, a press of the pointer,
 * or the window losing focus hides them.
 */
export const useShortcutHints = (
	modifier: HintModifier,
	enabled: boolean,
): boolean => {
	const [held, setHeld] = useState(false);

	useEffect(() => {
		if (!enabled) return;
		let pointerDown = false;
		const hide = () => setHeld(false);
		const onKeyDown = (event: KeyboardEvent) => {
			const press = asModifierEvent(event);
			if (continuesHintHold(press, modifier)) return;
			hide();
			if (pointerDown || !startsHintHold(press, modifier)) return;
			setHeld(true);
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (endsHintHold(event, modifier)) hide();
		};
		const onPointerDown = () => {
			pointerDown = true;
			hide();
		};
		const onPointerUp = () => {
			pointerDown = false;
		};
		const onVisibility = () => {
			if (document.hidden) hide();
		};
		window.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("keyup", onKeyUp, true);
		window.addEventListener("blur", hide);
		window.addEventListener("pointerdown", onPointerDown, true);
		window.addEventListener("pointerup", onPointerUp, true);
		window.addEventListener("pointercancel", onPointerUp, true);
		window.addEventListener("dragstart", onPointerDown, true);
		window.addEventListener("dragend", onPointerUp, true);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			hide();
			window.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("keyup", onKeyUp, true);
			window.removeEventListener("blur", hide);
			window.removeEventListener("pointerdown", onPointerDown, true);
			window.removeEventListener("pointerup", onPointerUp, true);
			window.removeEventListener("pointercancel", onPointerUp, true);
			window.removeEventListener("dragstart", onPointerDown, true);
			window.removeEventListener("dragend", onPointerUp, true);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [modifier, enabled]);

	return useShowDelay(enabled && held, HINT_TIMINGS);
};
