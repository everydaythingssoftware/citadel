import { useCallback, useMemo } from "react";
import type { FilterState, ViewFilterState } from "@/lib/filter-conditions";
import {
	type FilterExpression,
	validateExpression,
} from "@/lib/filter-expression";
import {
	applyPageFilters,
	expressionOfLayer,
	expressionOfPage,
	expressionOfShown,
	layerWithExpression,
	shownWithExpression,
	writePageExpression,
} from "@/lib/filter-target";
import {
	layerWithRoute,
	type ShelfLayer,
	shownWithFilterState,
} from "@/lib/shelf-layer";
import {
	type BookRouteFilters,
	cleanRoute,
	type ShownView,
} from "@/lib/shelves";
import {
	layerFor,
	type ShelfEditDraft,
	setEditingShelfShown,
	setShelfLayer,
	useShelfSession,
} from "@/stores/library-view/shelf-session";
import { useLibraryView } from "@/stores/library-view/store";

export type FilterTargetMode = "layer" | "page";

export interface FilterTargetInput {
	route: BookRouteFilters;
	view: ViewFilterState;
	editingShelfId: string | null;
	editingDraft: ShelfEditDraft | null;
	editingShown: ShownView | null;
	layerShelfId: string | null;
	layer: ShelfLayer | null;
	writeRoute: (route: BookRouteFilters, mode: FilterTargetMode) => void;
}

export interface FilterTarget {
	expression: FilterExpression;
	applyState: (state: FilterState) => void;
	applyExpression: (
		expression: FilterExpression,
		options?: { clearQuery?: boolean },
	) => void;
}

/** Resolves and writes filters across Edit Shelf, a shelf layer, and the page. */
export const useFilterTarget = ({
	route,
	view,
	editingShelfId,
	editingDraft,
	editingShown,
	layerShelfId,
	layer,
	writeRoute,
}: FilterTargetInput): FilterTarget => {
	const expression = useMemo<FilterExpression>(() => {
		if (editingShelfId !== null) {
			const shown = editingDraft?.shown ?? editingShown;
			if (shown !== null) return expressionOfShown(shown);
		}
		if (layerShelfId !== null && layer !== null)
			return expressionOfLayer(layer);
		return expressionOfPage(route, view);
	}, [
		editingShelfId,
		editingDraft,
		editingShown,
		layerShelfId,
		layer,
		route,
		view,
	]);

	const applyState = useCallback(
		(next: FilterState) => {
			if (editingShelfId !== null) {
				const draft = useShelfSession.getState().editingDraft;
				if (draft === null || draft.shelfId !== editingShelfId) return;
				setEditingShelfShown(
					editingShelfId,
					shownWithFilterState(draft.shown, next),
				);
				return;
			}
			if (layerShelfId !== null) {
				const { rules: _rules, ...rest } = layerFor(
					useShelfSession.getState(),
					layerShelfId,
				);
				const nextRoute = cleanRoute(next.route);
				setShelfLayer(layerShelfId, {
					...rest,
					filters: { ...next, route: nextRoute, placeless: true },
				});
				writeRoute(nextRoute, "layer");
				return;
			}
			applyPageFilters(useLibraryView.getState(), next, null);
			writeRoute(next.route, "page");
		},
		[editingShelfId, layerShelfId, writeRoute],
	);

	const applyExpression = useCallback(
		(next: FilterExpression, options?: { clearQuery?: boolean }) => {
			validateExpression(next);
			if (editingShelfId !== null) {
				const draft = useShelfSession.getState().editingDraft;
				if (draft === null || draft.shelfId !== editingShelfId) return;
				const shown = options?.clearQuery
					? { ...draft.shown, query: "" }
					: draft.shown;
				setEditingShelfShown(editingShelfId, shownWithExpression(shown, next));
				return;
			}
			if (layerShelfId !== null) {
				const fresh = layerWithRoute(
					layerFor(useShelfSession.getState(), layerShelfId),
					route,
				);
				const applied = layerWithExpression(fresh, next);
				setShelfLayer(layerShelfId, applied.layer);
				writeRoute(applied.route, "layer");
				return;
			}
			const nextRoute = writePageExpression(
				useLibraryView.getState(),
				route,
				next,
			);
			writeRoute(nextRoute, "page");
		},
		[editingShelfId, layerShelfId, route, writeRoute],
	);

	return { expression, applyState, applyExpression };
};
