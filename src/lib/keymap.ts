import type { OperatingSystem } from "@/lib/platform/os";

export interface KeymapEventLike {
	key: string;
	/** The physical key ("Digit1"), for chords the layout respells. */
	code?: string;
	metaKey: boolean;
	ctrlKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
}

export interface EditableTargetLike {
	tagName?: string;
	isContentEditable?: boolean;
	/** An `<input>`'s type: checkboxes and buttons take no typing. */
	type?: string;
	value?: unknown;
}

export interface KeymapDispatchEventLike extends KeymapEventLike {
	target?: EditableTargetLike | null;
	preventDefault?: () => void;
}

export interface ParsedChord {
	key: string;
	/** ⌘ on macOS and iOS, Ctrl elsewhere. */
	mod: boolean;
	/** Ctrl itself: on macOS a key of its own, elsewhere the same as `mod`. */
	ctrl: boolean;
	shift: boolean;
	alt: boolean;
}

/** Whether `mod` is ⌘ there: Apple keyboards, the Mac and iPad. */
export const usesCommandKey = (os: OperatingSystem): boolean =>
	os === "macos" || os === "ios";

let chordPlatform: OperatingSystem = "other";

/**
 * Which keyboard `mod` means when a caller doesn't say: set once at startup
 * from the detected OS, so ⌘ alone is `mod` on a Mac and Ctrl alone elsewhere.
 */
export const setChordPlatform = (os: OperatingSystem) => {
	chordPlatform = os;
};

export const parseChord = (chord: string): ParsedChord => {
	const parts = chord.toLowerCase().split("+");
	const key = parts.at(-1) ?? "";
	const modifiers = new Set(parts.slice(0, -1));
	return {
		key,
		mod: modifiers.has("mod"),
		ctrl: modifiers.has("ctrl"),
		shift: modifiers.has("shift"),
		alt: modifiers.has("alt"),
	};
};

const KEY_NAMES: Record<string, string> = { " ": "space" };

const keyName = (key: string): string => {
	const lower = key.toLowerCase();
	return KEY_NAMES[lower] ?? lower;
};

/**
 * A digit chord is the digit row's key, whatever it types: AZERTY's
 * unshifted row types "&é\"'(", so Ctrl+1 arrives as Ctrl+&.
 */
const keyMatches = (event: KeymapEventLike, key: string): boolean =>
	keyName(event.key) === key ||
	(/^[0-9]$/.test(key) &&
		(event.code === `Digit${key}` || event.code === `Numpad${key}`));

export const eventMatchesChord = (
	event: KeymapEventLike,
	chord: string,
	os: OperatingSystem = chordPlatform,
): boolean => {
	const parsed = parseChord(chord);
	const command = usesCommandKey(os);
	const wantsMeta = command && parsed.mod;
	const wantsCtrl = command ? parsed.ctrl : parsed.mod || parsed.ctrl;
	return (
		keyMatches(event, parsed.key) &&
		event.metaKey === wantsMeta &&
		event.ctrlKey === wantsCtrl &&
		event.shiftKey === parsed.shift &&
		event.altKey === parsed.alt
	);
};

const EDITABLE_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);

const UNTYPED_INPUT_TYPES = new Set([
	"button",
	"checkbox",
	"color",
	"file",
	"image",
	"radio",
	"range",
	"reset",
	"submit",
]);

export const isEditableTarget = (
	target: EditableTargetLike | null | undefined,
): boolean => {
	if (!target) return false;
	if (target.isContentEditable) return true;
	const tagName = target.tagName?.toUpperCase();
	if (tagName === "INPUT" && target.type !== undefined)
		return !UNTYPED_INPUT_TYPES.has(target.type.toLowerCase());
	return tagName !== undefined && EDITABLE_TAG_NAMES.has(tagName);
};

/**
 * Whether an Escape closes an open inspector panel: on the first press
 * wherever focus is (the grid beside it, the panel, the page), unless a
 * menu, pop-up, sheet or alert is on top (`layerAbove`), or focus is in a
 * field with text for Escape to clear first.
 */
export const panelTakesEscape = (
	target: EditableTargetLike | null | undefined,
	layerAbove: boolean,
): boolean =>
	!layerAbove &&
	!(
		isEditableTarget(target) &&
		!target?.isContentEditable &&
		typeof target?.value === "string" &&
		target.value !== ""
	);

export interface KeyBinding {
	chord: string;
	allowInEditable?: boolean;
	when?: (event: KeymapDispatchEventLike) => boolean;
	onMatch: (event: KeymapDispatchEventLike) => void;
}

export const createKeymapHandler =
	(bindings: KeyBinding[], os: OperatingSystem = chordPlatform) =>
	(event: KeymapDispatchEventLike): boolean => {
		const editable = isEditableTarget(event.target);
		for (const binding of bindings) {
			if (editable && !binding.allowInEditable) continue;
			if (!eventMatchesChord(event, binding.chord, os)) continue;
			if (binding.when && !binding.when(event)) continue;
			event.preventDefault?.();
			binding.onMatch(event);
			return true;
		}
		return false;
	};

export type SelectionDirection =
	| "up"
	| "down"
	| "left"
	| "right"
	| "first"
	| "last"
	| "pageUp"
	| "pageDown";

export const NO_SELECTION = -1;

export interface MoveSelectionOptions {
	index: number;
	count: number;
	columns: number;
	direction: SelectionDirection;
	/** How many rows a page key moves: as many as fit in the viewport. */
	rowsPerPage?: number;
}

export const moveSelection = ({
	index,
	count,
	columns,
	direction,
	rowsPerPage = 1,
}: MoveSelectionOptions): number => {
	if (count === 0) return NO_SELECTION;
	if (direction === "first") return 0;
	if (direction === "last") return count - 1;
	if (index < 0) {
		return direction === "down" ||
			direction === "right" ||
			direction === "pageDown"
			? 0
			: NO_SELECTION;
	}
	const current = Math.min(index, count - 1);
	const page = Math.max(rowsPerPage, 1) * columns;
	switch (direction) {
		// A page key keeps the column, stopping at the first or last row.
		case "pageDown": {
			const candidate = current + page;
			if (candidate < count) return candidate;
			const lastRowStart = Math.floor((count - 1) / columns) * columns;
			return Math.min(lastRowStart + (current % columns), count - 1);
		}
		case "pageUp": {
			const candidate = current - page;
			return candidate < 0 ? current % columns : candidate;
		}
		case "right":
			return Math.min(current + 1, count - 1);
		case "left":
			return Math.max(current - 1, 0);
		case "down": {
			const candidate = current + columns;
			if (candidate < count) return candidate;
			const lastRowStart = Math.floor((count - 1) / columns) * columns;
			return current >= lastRowStart ? current : count - 1;
		}
		case "up": {
			const candidate = current - columns;
			return candidate < 0 ? current : candidate;
		}
	}
};
