import { create } from "zustand";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import { shelves as shelvesService } from "@/lib/services/shelves";
import { defaultUnreadFilter } from "@/lib/shelves";
import {
	resetShelfSession,
	settleShelfSession,
} from "@/stores/library-view/shelf-session";

interface ShelvesState {
	shelves: SmartShelf[];
	/** The library these shelves belong to; the web app's key while signed in. */
	libraryId: string | null;
	loaded: boolean;
	loading: boolean;
	error: string | null;
	setLibrary: (libraryId: string | null) => Promise<void>;
	refresh: () => Promise<void>;
	createShelf: (
		libraryId: string,
		name: string,
		filter: SmartShelfFilter,
	) => Promise<SmartShelf>;
	updateShelf: (id: string, filter: SmartShelfFilter) => Promise<SmartShelf>;
	renameShelf: (id: string, name: string) => Promise<SmartShelf>;
	deleteShelf: (id: string) => Promise<void>;
	reorderShelves: (libraryId: string, orderedIds: string[]) => Promise<void>;
}

const message = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

const validateShelfName = (name: string, otherShelves: SmartShelf[]) => {
	const trimmed = name.trim();
	if (trimmed.length === 0) {
		throw new Error("Shelf name cannot be empty");
	}
	const lowered = trimmed.toLowerCase();
	if (otherShelves.some((shelf) => shelf.name.toLowerCase() === lowered)) {
		throw new Error(`A shelf named “${trimmed}” already exists.`);
	}
	return trimmed;
};

/** Libraries whose default Unread shelf has already been settled this run. */
const defaultEnsured = new Set<string>();
let requestToken = 0;

const withDefaultShelf = async (libraryId: string): Promise<SmartShelf[]> => {
	let listed = await shelvesService.list(libraryId);
	if (defaultEnsured.has(libraryId) || listed.length > 0) return listed;
	defaultEnsured.add(libraryId);
	try {
		const created = await shelvesService.ensureDefault(libraryId, {
			name: "Unread",
			filter: defaultUnreadFilter(),
		});
		if (created !== null) return [created];
		listed = await shelvesService.list(libraryId);
		return listed;
	} catch (error) {
		const again = await shelvesService.list(libraryId).catch(() => []);
		if (again.length > 0) return again;
		defaultEnsured.delete(libraryId);
		throw error;
	}
};

const replaceShelf = (
	shelves: SmartShelf[],
	updated: SmartShelf,
): SmartShelf[] => {
	const index = shelves.findIndex((shelf) => shelf.id === updated.id);
	if (index === -1) return [...shelves, updated];
	return shelves.map((shelf, at) => (at === index ? updated : shelf));
};

export const useShelves = create<ShelvesState>((set, get) => ({
	shelves: [],
	libraryId: null,
	loaded: false,
	loading: false,
	error: null,

	setLibrary: async (libraryId) => {
		if (libraryId === null || libraryId.length === 0) {
			requestToken += 1;
			set({
				shelves: [],
				libraryId: null,
				loaded: false,
				loading: false,
				error: null,
			});
			return;
		}
		const current = get();
		if (current.libraryId === libraryId && (current.loaded || current.loading))
			return;
		const changed = current.libraryId !== libraryId;
		const token = ++requestToken;
		if (changed) resetShelfSession();
		set({
			shelves: [],
			libraryId,
			loaded: false,
			loading: true,
			error: null,
		});
		try {
			const shelves = await withDefaultShelf(libraryId);
			if (token !== requestToken || get().libraryId !== libraryId) return;
			settleShelfSession(shelves.map((shelf) => shelf.id));
			set({ shelves, loaded: true, loading: false, error: null });
		} catch (error) {
			if (token !== requestToken || get().libraryId !== libraryId) return;
			set({
				shelves: [],
				loaded: false,
				loading: false,
				error: message(error),
			});
		}
	},

	refresh: async () => {
		const { libraryId, loaded, loading } = get();
		if (libraryId === null) return;
		if (!loaded && !loading) return get().setLibrary(libraryId);
		if (loading) return;
		const token = requestToken;
		try {
			const shelves = await shelvesService.list(libraryId);
			if (token !== requestToken || get().libraryId !== libraryId) return;
			settleShelfSession(shelves.map((shelf) => shelf.id));
			set({ shelves, loaded: true, error: null });
		} catch (error) {
			if (token !== requestToken || get().libraryId !== libraryId) return;
			set({ error: message(error) });
		}
	},

	createShelf: async (libraryId, name, filter) => {
		const trimmed = validateShelfName(
			name,
			get().libraryId === libraryId ? get().shelves : [],
		);
		const created = await shelvesService.create(libraryId, {
			name: trimmed,
			filter,
		});
		if (get().libraryId === libraryId) {
			set((state) => ({ shelves: replaceShelf(state.shelves, created) }));
		}
		return created;
	},

	updateShelf: async (id, filter) => {
		const current = get().shelves.find((shelf) => shelf.id === id);
		if (current === undefined) throw new Error(`No shelf with id ${id}`);
		const updated = await shelvesService.update(id, {
			name: current.name,
			filter,
		});
		set((state) => ({ shelves: replaceShelf(state.shelves, updated) }));
		return updated;
	},

	renameShelf: async (id, name) => {
		const shelves = get().shelves;
		const current = shelves.find((shelf) => shelf.id === id);
		if (current === undefined) throw new Error(`No shelf with id ${id}`);
		const trimmed = validateShelfName(
			name,
			shelves.filter((shelf) => shelf.id !== id),
		);
		const renamed = await shelvesService.rename(id, trimmed);
		set((state) => ({ shelves: replaceShelf(state.shelves, renamed) }));
		return renamed;
	},

	deleteShelf: async (id) => {
		if (!get().shelves.some((shelf) => shelf.id === id)) return;
		await shelvesService.delete(id);
		set((state) => ({
			shelves: state.shelves.filter((shelf) => shelf.id !== id),
		}));
		settleShelfSession(get().shelves.map((shelf) => shelf.id));
	},

	reorderShelves: async (libraryId, orderedIds) => {
		await shelvesService.reorder(libraryId, orderedIds);
		if (get().libraryId !== libraryId) return;
		const current = get().shelves;
		const byId = new Map(current.map((shelf) => [shelf.id, shelf]));
		const next = orderedIds.flatMap((id) => {
			const shelf = byId.get(id);
			return shelf === undefined ? [] : [shelf];
		});
		if (next.length === current.length && next.length === orderedIds.length)
			set({ shelves: next });
	},
}));
