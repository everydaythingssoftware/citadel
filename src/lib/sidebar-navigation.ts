import type { GoDestination } from "@/bindings";
import {
	type BookPageMatch,
	bookPageSidebarItem,
	type Place,
	type SubjectListLink,
	subjectListLink,
} from "@/lib/book-page";
import { type EditableTargetLike, isEditableTarget } from "@/lib/keymap";

/**
 * The sidebar's items that open a route, in order (⌘1…5): one for each Go
 * menu item. The sidebar's rows, the Go menu, the shortcuts list and the
 * keys that walk the sidebar all read this table.
 */
export const SIDEBAR_ROUTES = {
	allBooks: { path: "/", label: "All Books" },
	authors: { path: "/authors", label: "Authors" },
	series: { path: "/series", label: "Series" },
	tags: { path: "/tags", label: "Tags" },
	publishers: { path: "/publishers", label: "Publishers" },
} as const satisfies Record<GoDestination, { path: string; label: string }>;

/** The route items' ids, in sidebar order. */
export const SIDEBAR_ROUTE_IDS = Object.keys(SIDEBAR_ROUTES) as GoDestination[];

/**
 * The sidebar's items in display order, for the keys that walk it: the
 * route items, then the shelves. Only how each opens differs.
 */
export type SidebarItem =
	| { kind: "route"; id: GoDestination }
	| { kind: "shelf"; index: number };

export const sidebarItems = (shelfCount: number): SidebarItem[] => [
	...SIDEBAR_ROUTE_IDS.map((id) => ({ kind: "route" as const, id })),
	...Array.from({ length: shelfCount }, (_, index) => ({
		kind: "shelf" as const,
		index,
	})),
];

/** The digit a sidebar item's shortcut uses (⌘1…⌘9), by display position. */
export const sidebarItemDigit = (position: number): number | null =>
	position >= 0 && position < 9 ? position + 1 : null;

/** A shelf's display position, after the route items. */
export const shelfPosition = (index: number): number =>
	SIDEBAR_ROUTE_IDS.length + index;

/**
 * The item showing now, by display position, or -1 when none is (Settings).
 * A book page lights its own item: a subject's page its list, a shelf's
 * page that shelf (none, if the sidebar doesn't list it). A book opened
 * for editing still belongs to All Books.
 */
export const activeSidebarPosition = ({
	pathname,
	bookPage,
	shelfIds,
}: {
	pathname: string;
	/** The book page showing, if the page is one. */
	bookPage: BookPageMatch;
	/** The sidebar's shelves, in its order. */
	shelfIds: readonly string[];
}): number => {
	const item = bookPageSidebarItem(bookPage);
	if (item.isSome) {
		if (item.value.kind === "route")
			return SIDEBAR_ROUTE_IDS.indexOf(item.value.id);
		const index = shelfIds.indexOf(item.value.id);
		return index < 0 ? -1 : shelfPosition(index);
	}
	if (pathname.startsWith("/books/")) return 0;
	return SIDEBAR_ROUTE_IDS.findIndex(
		(id) => SIDEBAR_ROUTES[id].path === pathname,
	);
};

/** The list a page sits under: its sidebar item's name, and the way there. */
export interface PlaceSection {
	label: string;
	link: SubjectListLink;
}

/**
 * The list above a subject's page, which its heading links up to: Authors
 * for an author. All Books and a shelf's page sit under no list.
 */
export const placeSection = (place: Place): PlaceSection | null => {
	if (place.kind === "allBooks" || place.kind === "shelf") return null;
	const link = subjectListLink(place.kind);
	const id = SIDEBAR_ROUTE_IDS.find(
		(candidate) => SIDEBAR_ROUTES[candidate].path === link.to,
	);
	return id === undefined ? null : { label: SIDEBAR_ROUTES[id].label, link };
};

/**
 * The next (`step` 1) or previous (-1) item, wrapping at both ends; from
 * nowhere, the first or the last.
 */
export const stepSidebarPosition = (
	position: number,
	count: number,
	step: 1 | -1,
): number => {
	if (count <= 0) return -1;
	if (position < 0 || position >= count) return step > 0 ? 0 : count - 1;
	return (position + step + count) % count;
};

/** The key that reveals the sidebar's shortcut digits when held alone. */
export type HintModifier = "Control" | "Meta";

export interface ModifierKeyEvent {
	key: string;
	/** The physical key, for digit chords on layouts like AZERTY. */
	code?: string;
	repeat: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
	target?: EditableTargetLike | null;
}

/**
 * Whether a key press starts the hold that reveals the digits: the modifier
 * pressed alone (no other modifier held), outside a field, where its
 * shortcuts work.
 */
export const startsHintHold = (
	event: ModifierKeyEvent,
	modifier: HintModifier,
): boolean =>
	event.key === modifier &&
	!event.repeat &&
	event.ctrlKey === (modifier === "Control") &&
	event.metaKey === (modifier === "Meta") &&
	!event.altKey &&
	!event.shiftKey &&
	!isEditableTarget(event.target);

const holdsModifier = (event: ModifierKeyEvent, modifier: HintModifier) =>
	(modifier === "Control" ? event.ctrlKey : event.metaKey) && !event.altKey;

/**
 * A press that keeps the digits showing while the modifier stays down: its
 * own auto-repeat, Shift on its way to ⇧Tab, and the chords that walk the
 * sidebar (modifier+digit; Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Page Up/Down),
 * so the person can hop items and watch where they land.
 */
export const continuesHintHold = (
	event: ModifierKeyEvent,
	modifier: HintModifier,
): boolean => {
	if (event.key === modifier) return event.repeat;
	if (!holdsModifier(event, modifier)) return false;
	if (event.key === "Shift") return true;
	if (/^Digit[1-9]$/.test(event.code ?? "") && !event.shiftKey) return true;
	if (modifier !== "Control") return false;
	if (event.key === "Tab") return true;
	return (
		(event.key === "PageUp" || event.key === "PageDown") && !event.shiftKey
	);
};

/**
 * A release that ends the hold: the modifier's own, or any key once the
 * modifier is no longer down. Releasing a walking chord's key does not.
 */
export const endsHintHold = (
	event: Pick<ModifierKeyEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
	modifier: HintModifier,
): boolean =>
	event.key === modifier ||
	!(modifier === "Control" ? event.ctrlKey : event.metaKey);
