import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui";
import type { OpenShelf } from "@/lib/hooks/use-open-shelf";
import {
	useShelfDelete,
	type ShelfDelete,
} from "@/lib/hooks/use-shelf-actions";
import { shelfNavigation } from "@/lib/navigation/shelf-routes";
import type { Option } from "@/lib/option";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { createSaveGate, type SaveGate } from "@/lib/save-gate";
import { foldLayer, layerRoute, type ShelfLayer } from "@/lib/shelf-layer";
import {
	carryShelfSources,
	draftFromStatus,
	reconcileShelfSources,
	shelfSourceChanges,
	sourcesChanged as shelfSourcesChanged,
	sourcesToCarry,
} from "@/lib/shelf-sources";
import {
	leaveOut,
	membersChanged,
	NO_MEMBERS,
	type ShelfMembers,
	shelfMembers,
	withMembers,
} from "@/lib/shelf-members";
import {
	type ShownView,
	shownFromShelfFilter,
	shelfFilterOf,
} from "@/lib/shelves";
import { useLibraryView } from "@/stores/library-view/store";
import {
	openShelfSheet,
	setShelfSheetOpen,
	useMenuRequests,
} from "@/stores/menu-requests/store";
import {
	clearShelfLayer,
	revertEditingShelfSources,
	setEditingShelf,
	setEditingShelfShown,
	setShelfLayer,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useLibraryStore } from "@/stores/library/store";
import { useSources } from "@/stores/sources/store";
import { sources as sourcesService } from "@/lib/services/sources";
import { acknowledgeShelf } from "@/stores/shelf-drop/store";
import {
	createSmartShelf,
	updateSmartShelf,
	updateSmartShelfWithUndo,
} from "@/stores/shelves/actions";
import { useShelves } from "@/stores/shelves/store";
import { registerUndo } from "@/stores/undo/store";
import { shelfUpdateUndo } from "@/lib/shelf-update-undo";

/** An updated shelf drops its one-of-each fields, now kept as lists. */
const SHELF_LEGACY_CLEARED = {
	language: undefined,
	format: undefined,
	authorId: undefined,
	seriesId: undefined,
	tagId: undefined,
	publisherId: undefined,
} as const;

export interface ShelfDraft {
	/** The shelf open here, and whether it is changed (a draft). */
	openShelf: Option<OpenShelf>;
	/**
	 * Saves the draft to the open shelf: Update shelf, ⌘S. Out of edit
	 * mode, folds the filters laid over the shelf into its rules.
	 */
	update: () => void;
	/** Filters laid over the shelf would change its rules (`foldLayer`). */
	canFold: boolean;
	/**
	 * The shelf as it was when edit mode began: its rules as saved, and its
	 * books added and left out by hand as they were.
	 */
	revert: () => void;
	/** Edit mode changed the rules or the books added and left out. */
	canRevert: boolean;
	/**
	 * Save is writing the shelf and linking or unlinking its sources: Save
	 * and Revert wait until it settles, and a second Save does nothing.
	 */
	saving: boolean;
	/** Save as shelf… or Save as new shelf…, ⇧⌘S. */
	saveAsNew: () => void;
	duplicate: (shelf: SmartShelf) => void;
	deletion: ShelfDelete;
}

const failed = (what: string, error: unknown): void => {
	toast.show({
		title: `Couldn’t ${what}`,
		message: error instanceof Error ? error.message : String(error),
	});
};

/**
 * A changed shelf is a draft until saved: Update shelf saves it, Revert
 * drops it, Save as new shelf… keeps both. The shelf's own menu renames,
 * duplicates and deletes it.
 */
export const useShelfDraft = (
	openShelf: Option<OpenShelf>,
	shown: ShownView,
	libraryId: string | undefined,
	/** Saved: the shelf leaves edit mode. */
	onSettled: () => void,
	/** The filters laid over the shelf, out of edit mode; none without. */
	layer: ShelfLayer | null = null,
): ShelfDraft => {
	const navigate = useNavigate();
	// The legacy shelf id follows the shelf path, so this still says whether
	// the shelf is the one open when Undo or Redo runs later.
	const isOpenShelf = (id: string) =>
		useLibraryView.getState().activeShelfId === id;
	const deletion = useShelfDelete();
	const [saving, setSaving] = useState(false);
	// One save at a time; the gate answers a second click before React has
	// rendered Save disabled.
	const gate = useRef<SaveGate | null>(null);
	gate.current ??= createSaveGate(setSaving);
	const savingGate = gate.current;
	const whileSaving = (work: () => Promise<void>) => {
		savingGate.run(work);
	};
	const folded =
		openShelf.isSome && !openShelf.value.edited && layer !== null
			? foldLayer({
					filter: openShelf.value.shelf.filter,
					shown,
					layer,
					libraryId,
				})
			: null;
	// The books added and left out as edit mode began, if they have changed.
	const editingMembers = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingMembers
			: null,
	);
	const membersToRestore =
		openShelf.isSome &&
		editingMembers !== null &&
		membersChanged(editingMembers, shelfMembers(openShelf.value.shelf.filter))
			? editingMembers
			: null;
	const editingSources = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingSources
			: null,
	);
	const editingSourceBaseline = useShelfSession((s) =>
		openShelf.isSome && s.editingShelfId === openShelf.value.shelf.id
			? s.editingSourceBaseline
			: null,
	);
	const sourcesChanged =
		editingSources !== null &&
		editingSourceBaseline !== null &&
		shelfSourcesChanged(editingSourceBaseline, editingSources);
	const persistSources = async (shelfId: string): Promise<void> => {
		if (editingSources === null) return;
		const current = (await sourcesService.shelfSources(shelfId)).map(
			draftFromStatus,
		);
		const changes = shelfSourceChanges(current, editingSources);
		if (changes.added.length === 0 && changes.removed.length === 0) return;
		await reconcileShelfSources(
			shelfId,
			current,
			editingSources,
			sourcesService,
		);
		await useSources.getState().loadShelfSources(shelfId, true);
		useLibraryStore.getState().actions.invalidateBooks();
	};
	const savedShelf = (id: string) =>
		useShelves.getState().shelves.find((candidate) => candidate.id === id);
	// The shelf as saved, with `layer` over it (or none), if it is still the
	// one open; its sidebar row flashes to say it changed.
	const show = (id: string, layer: ShelfLayer | null) => {
		if (layer === null) clearShelfLayer();
		else setShelfLayer(id, layer);
		const saved = savedShelf(id);
		if (saved !== undefined && isOpenShelf(id)) {
			void navigate(
				shelfNavigation(id, layer === null ? {} : layerRoute(layer)),
			);
		}
		acknowledgeShelf(id);
	};
	// Writes the update with Edit > Undo, which puts back the rules as they
	// were and, for filters folded in, lays them over the shelf again.
	const write = (
		shelf: SmartShelf,
		filter: SmartShelfFilter,
		layerBefore: ShelfLayer | null,
	): Promise<void> => {
		const before = { ...SHELF_LEGACY_CLEARED, ...shelf.filter };
		const after = { ...SHELF_LEGACY_CLEARED, ...filter };
		return updateSmartShelfWithUndo(shelf.id, after).then(() =>
			registerUndo(
				shelfUpdateUndo({
					before: { filter: before, layer: layerBefore },
					after: { filter: after, layer: null },
					write: (rules) => updateSmartShelfWithUndo(shelf.id, rules),
					show: (layer) => show(shelf.id, layer),
				}),
			),
		);
	};
	// The layer joins the shelf's rules; the page shows the shelf as saved,
	// its sidebar row flashing to say so, as it does when it takes books.
	const fold = (shelf: SmartShelf, filter: SmartShelfFilter) => {
		const layerBefore = layer;
		whileSaving(() =>
			write(shelf, filter, layerBefore)
				.then(() => show(shelf.id, null))
				.catch((error: unknown) => failed("update the shelf", error)),
		);
	};
	const update = () => {
		if (!openShelf.isSome || savingGate.saving) return;
		const { shelf } = openShelf.value;
		if (!openShelf.value.edited) {
			if (folded !== null) {
				fold(shelf, folded);
				return;
			}
			if (sourcesChanged) {
				whileSaving(() =>
					persistSources(shelf.id)
						.then(() => {
							onSettled();
							acknowledgeShelf(shelf.id);
						})
						.catch((error: unknown) => failed("update the shelf", error)),
				);
				return;
			}
			// Member changes saved as they happened; Save settles edit mode.
			if (membersToRestore !== null) {
				onSettled();
				acknowledgeShelf(shelf.id);
			}
			return;
		}
		// Sources reconcile first: a failed add (a bad key, a network miss)
		// leaves the shelf's rules draft as it was so Save can be retried.
		whileSaving(() =>
			persistSources(shelf.id)
				.then(() =>
					// The rules change; the books added and left out by hand stay.
					write(
						shelf,
						withMembers(
							shelfFilterOf(shown, libraryId),
							shelfMembers(shelf.filter),
							libraryId,
						),
						null,
					),
				)
				.then(() => {
					onSettled();
					// The chips leave as edit mode ends; the shelf's row flashes
					// to say it kept them.
					acknowledgeShelf(shelf.id);
				})
				.catch((error: unknown) => failed("update the shelf", error)),
		);
	};
	// Update Shelf (⌘S) from the menu bar or the keyboard.
	const pending = useMenuRequests((s) => s.updateShelfPending);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per request
	useEffect(() => {
		if (!pending) return;
		useMenuRequests.setState({ updateShelfPending: false });
		update();
	}, [pending]);
	return {
		openShelf,
		update,
		canFold: folded !== null,
		revert: () => {
			if (!openShelf.isSome || savingGate.saving) return;
			const { shelf } = openShelf.value;
			// The rules go back as saved, in place; a shelf opened for editing
			// stays in edit mode, its Revert dimmed again. Books added and left
			// out while editing go back too, and sources back to their baseline.
			// The View filters in the URL stay.
			if (sourcesChanged) revertEditingShelfSources(shelf.id);
			if (membersToRestore !== null) {
				void updateSmartShelf(
					shelf.id,
					withMembers(shelf.filter, membersToRestore, libraryId),
				)
					.then(() =>
						setEditingShelfShown(shelf.id, shownFromShelfFilter(shelf.filter)),
					)
					.catch((error: unknown) => failed("revert the shelf", error));
				return;
			}
			setEditingShelfShown(shelf.id, shownFromShelfFilter(shelf.filter));
		},
		canRevert:
			(openShelf.isSome && openShelf.value.edited) ||
			membersToRestore !== null ||
			sourcesChanged,
		saving,
		saveAsNew: () => {
			if (!savingGate.saving) setShelfSheetOpen(true);
		},
		duplicate: (shelf) =>
			openShelfSheet({ kind: "duplicate", shelfId: shelf.id }),
		deletion,
	};
};

export interface ShelfSheetModel {
	open: boolean;
	title: string;
	confirmLabel: string;
	name: string;
	error: string | null;
	/** The shelf is being made and its sources linked. */
	saving: boolean;
	setName: (name: string) => void;
	submit: () => Promise<void>;
	close: () => void;
}

/**
 * The shelf sheet: a name, nothing more. A shelf saved from the view is
 * named from its chips, ready to change; New Shelf… starts an empty manual
 * shelf, in edit mode; Duplicate… starts from "… copy". The sheet is the
 * page's: leaving closes it.
 */
export const useShelfSheet = (
	shown: ShownView,
	libraryId: string | undefined,
	defaultName: string,
	/** A new shelf saved from a shelf keeps its books added and left out. */
	members: ShelfMembers = NO_MEMBERS,
	/** A new shelf opens out of edit mode. */
	onCreated: () => void = () => {},
	/** The open shelf's View filters, whose temporary exclusions save too. */
	layer: ShelfLayer | null = null,
	/** The shelf open here, whose sources a shelf saved from it keeps. */
	openShelfId: string | null = null,
): ShelfSheetModel => {
	const navigate = useNavigate();
	const setActiveShelfId = useLibraryView((s) => s.setActiveShelfId);
	const open = useMenuRequests((s) => s.shelfSheetOpen);
	const mode = useMenuRequests((s) => s.shelfSheetMode);
	const shelves = useShelves((s) => s.shelves);
	const shelf =
		mode.kind === "duplicate"
			? shelves.find((candidate) => candidate.id === mode.shelfId)
			: undefined;
	const [name, setNameState] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const gate = useRef<SaveGate | null>(null);
	gate.current ??= createSaveGate(setSaving);
	const savingGate = gate.current;

	useEffect(() => () => setShelfSheetOpen(false), []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: named as it opens, never while typing
	useEffect(() => {
		if (!open) return;
		setError(null);
		setNameState(
			mode.kind === "new"
				? defaultName
				: mode.kind === "empty"
					? "New shelf"
					: `${shelf?.name ?? "Shelf"} copy`,
		);
	}, [open, mode]);

	const close = () => {
		setShelfSheetOpen(false);
		setError(null);
	};

	const create = async (trimmed: string) => {
		try {
			const savedMembers = layer?.excludedBookIds?.length
				? leaveOut(members, layer.excludedBookIds)
				: members;
			const created = await createSmartShelf(
				trimmed,
				mode.kind === "duplicate" && shelf !== undefined
					? shelf.filter
					: mode.kind === "empty"
						? shelfFilterOf(
								{
									query: "",
									sortOrder: shown.sortOrder,
									hideRead: false,
									route: {},
								},
								libraryId,
							)
						: withMembers(
								shelfFilterOf(shown, libraryId),
								savedMembers,
								libraryId,
							),
				libraryId,
			);
			const session = useShelfSession.getState();
			const carry = sourcesToCarry(mode, openShelfId, {
				shelfId: session.editingShelfId,
				sources: session.editingSources,
			});
			if (carry !== null) {
				// The shelf is made; a feed that can't be linked (a bad key, a
				// network miss) leaves it without that feed and says so.
				await carryShelfSources(
					carry.shelfId,
					created.id,
					carry.draft,
					sourcesService,
				).catch((e: unknown) => failed("link the shelf’s sources", e));
			}
			setActiveShelfId(created.id);
			onCreated();
			// A new empty shelf opens ready for books or rules.
			if (mode.kind === "empty")
				setEditingShelf(
					created.id,
					NO_MEMBERS,
					shownFromShelfFilter(created.filter),
				);
			void navigate(shelfNavigation(created.id));
			close();
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};
	const submit = async () => {
		const trimmed = name.trim();
		if (trimmed.length === 0) return;
		savingGate.run(() => create(trimmed));
	};

	return {
		open,
		title:
			mode.kind === "empty"
				? "New shelf"
				: mode.kind === "duplicate"
					? "Duplicate shelf"
					: "Save as shelf",
		confirmLabel:
			mode.kind === "empty"
				? "Create"
				: mode.kind === "duplicate"
					? "Duplicate"
					: "Save",
		name,
		error,
		saving,
		setName: (next) => {
			setNameState(next);
			setError(null);
		},
		submit,
		close,
	};
};
