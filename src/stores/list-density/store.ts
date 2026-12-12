import { create } from "zustand";

/**
 * The list view's cover height and the space above and below it. Fixed in
 * release builds; development builds tune them with `ListDensityTuner`.
 */
export interface ListDensity {
	coverHeight: number;
	rowPadding: number;
}

export const LIST_DENSITY: ListDensity = { coverHeight: 64, rowPadding: 8 };

const TUNED_KEY = "dev-list-density";

const loadTuned = (): ListDensity => {
	if (!import.meta.env.DEV) return LIST_DENSITY;
	try {
		const saved = JSON.parse(localStorage.getItem(TUNED_KEY) ?? "null");
		return { ...LIST_DENSITY, ...saved };
	} catch {
		return LIST_DENSITY;
	}
};

export const useListDensity = create<ListDensity>(loadTuned);

export const tuneListDensity = (change: Partial<ListDensity>) => {
	useListDensity.setState(change);
	localStorage.setItem(TUNED_KEY, JSON.stringify(useListDensity.getState()));
};

export const listRowHeight = ({ coverHeight, rowPadding }: ListDensity) =>
	coverHeight + 2 * rowPadding;
