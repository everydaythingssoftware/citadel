import { create } from "zustand";
import type { MenuShelf } from "@/bindings";
import { EMPTY_LAYER, type ShelfLayer } from "@/lib/shelf-layer";
import type { ShelfMembers } from "@/lib/shelf-members";
import type { ShownView } from "@/lib/shelves";

/** The shelf rules as edited live in Edit Shelf mode, before saving. */
export interface ShelfEditDraft {
	shelfId: string;
	shown: ShownView;
}

interface ShelfSessionState {
	/** The shelf in edit mode (Edit Shelf), if any. */
	editingShelfId: string | null;
	/** Its books added and left out by hand as edit mode began: Revert's. */
	editingMembers: ShelfMembers | null;
	/** Its rules as edited while in edit mode, kept out of the URL and settings. */
	editingDraft: ShelfEditDraft | null;
	/** The shelf the layer lies over; another shelf starts without one. */
	layerShelfId: string | null;
	layer: ShelfLayer;
	/** What the Library menu's shelf items act on, as the Books page has it. */
	menu: MenuShelf;
}

export const NO_SHELF_MENU: MenuShelf = {
	open: false,
	edited: false,
	canSaveAsNew: false,
};

/**
 * Which shelf is being edited, and the filters and search laid over the
 * open shelf for now (see shelf-layer). Kept here so the find field, which
 * the window owns, types into the same layer the page shows.
 */
export const useShelfSession = create<ShelfSessionState>(() => ({
	editingShelfId: null,
	editingMembers: null,
	editingDraft: null,
	layerShelfId: null,
	layer: EMPTY_LAYER,
	menu: NO_SHELF_MENU,
}));

export const setShelfMenu = (menu: MenuShelf) => {
	const current = useShelfSession.getState().menu;
	if (
		current.open !== menu.open ||
		current.edited !== menu.edited ||
		current.canSaveAsNew !== menu.canSaveAsNew
	)
		useShelfSession.setState({ menu });
};

/** The layer over a shelf: empty unless it was laid over that one. */
export const layerFor = (
	state: Pick<ShelfSessionState, "layerShelfId" | "layer">,
	shelfId: string | null,
): ShelfLayer =>
	shelfId !== null && state.layerShelfId === shelfId
		? state.layer
		: EMPTY_LAYER;

export const setShelfLayer = (shelfId: string, layer: ShelfLayer) =>
	useShelfSession.setState({ layerShelfId: shelfId, layer });

export const clearShelfLayer = () =>
	useShelfSession.setState({ layerShelfId: null, layer: EMPTY_LAYER });

/**
 * Edit Shelf; editing starts from the shelf itself, without the layer,
 * remembering its books added and left out so Revert can put them back.
 */
export const setEditingShelf = (
	shelfId: string | null,
	members: ShelfMembers | null = null,
	shown: ShownView | null = null,
) =>
	useShelfSession.setState(
		shelfId === null
			? { editingShelfId: null, editingMembers: null, editingDraft: null }
			: {
					editingShelfId: shelfId,
					editingMembers: members,
					editingDraft: shown === null ? null : { shelfId, shown },
				},
	);

/** Replaces the live Shelf-rules draft while editing a shelf. */
export const setEditingShelfShown = (shelfId: string, shown: ShownView) => {
	if (useShelfSession.getState().editingShelfId !== shelfId) return;
	useShelfSession.setState({ editingDraft: { shelfId, shown } });
};

/** Drops the draft, saved-member snapshot and layer when their shelf goes. */
export const settleShelfSession = (shelfIds: readonly string[]) => {
	const state = useShelfSession.getState();
	const editingGone =
		state.editingShelfId !== null && !shelfIds.includes(state.editingShelfId);
	const layerGone =
		state.layerShelfId !== null && !shelfIds.includes(state.layerShelfId);
	if (!editingGone && !layerGone) return;
	useShelfSession.setState({
		...(editingGone && {
			editingShelfId: null,
			editingMembers: null,
			editingDraft: null,
		}),
		...(layerGone && { layerShelfId: null, layer: EMPTY_LAYER }),
	});
};

/** Clears all shelf editing state, as a library switch must. */
export const resetShelfSession = () =>
	useShelfSession.setState({
		editingShelfId: null,
		editingMembers: null,
		editingDraft: null,
		layerShelfId: null,
		layer: EMPTY_LAYER,
	});
