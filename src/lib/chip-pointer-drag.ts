import type { ChipDragSource, ChipDropTarget } from "@/lib/filter-groups";

const DRAG_THRESHOLD_PX = 6;

interface RegisteredTarget {
	target: ChipDropTarget;
	/** Owning group index when this target is a group tray. */
	groupItem?: number;
	/** Condition key when this target is a chip, so a chip ignores itself. */
	chipKey?: string;
}

const targets = new WeakMap<HTMLElement, RegisteredTarget>();

export const registerChipDropTarget = (
	element: HTMLElement | null,
	entry: RegisteredTarget,
): (() => void) => {
	if (element === null) return () => {};
	targets.set(element, entry);
	return () => {
		targets.delete(element);
	};
};

interface ResolvedHit {
	element: HTMLElement;
	entry: RegisteredTarget;
}

const hitTargetAt = (
	x: number,
	y: number,
	sourceKey: string,
	sourceGroupItem: number | undefined,
): ResolvedHit | null => {
	const stack = document.elementsFromPoint(x, y);
	let groupFallback: ResolvedHit | null = null;
	for (const node of stack) {
		if (!(node instanceof HTMLElement)) continue;
		const entry = targets.get(node);
		if (entry === undefined) continue;
		if (entry.target.kind === "chip") {
			if (entry.chipKey === sourceKey) continue;
			return { element: node, entry };
		}
		if (entry.target.kind === "group" && groupFallback === null) {
			if (sourceGroupItem !== undefined && entry.groupItem === sourceGroupItem)
				continue;
			groupFallback = { element: node, entry };
		}
	}
	return groupFallback;
};

const isOverOwnGroup = (
	x: number,
	y: number,
	sourceGroupItem: number | undefined,
): boolean => {
	if (sourceGroupItem === undefined) return false;
	for (const node of document.elementsFromPoint(x, y)) {
		if (!(node instanceof HTMLElement)) continue;
		const entry = targets.get(node);
		if (
			entry !== undefined &&
			entry.target.kind === "group" &&
			entry.groupItem === sourceGroupItem
		)
			return true;
	}
	return false;
};

const createGhost = (sourceEl: HTMLElement, rect: DOMRect): HTMLElement => {
	const clone = sourceEl.cloneNode(true) as HTMLElement;
	clone.style.position = "fixed";
	clone.style.left = `${rect.left}px`;
	clone.style.top = `${rect.top}px`;
	clone.style.width = `${rect.width}px`;
	clone.style.height = `${rect.height}px`;
	clone.style.margin = "0";
	clone.style.pointerEvents = "none";
	clone.style.zIndex = "9999";
	clone.style.opacity = "0.92";
	clone.style.boxShadow = "0 6px 18px oklch(0% 0 0 / 0.18)";
	clone.style.transform = "scale(1.03)";
	clone.style.transition = "none";
	document.body.appendChild(clone);
	return clone;
};

const setHighlight = (hit: ResolvedHit | null, on: boolean) => {
	if (hit === null) return;
	const attr =
		hit.entry.target.kind === "group" ? "data-over" : "data-drop-target";
	if (on) hit.element.setAttribute(attr, "true");
	else hit.element.removeAttribute(attr);
};

/**
 * Pointer-based drag-and-drop for filter chips. Avoids HTML5 draggable so
 * macOS Tauri's native file-drop handler never intercepts chip drags, and
 * lets grouped chips be pulled out to top level by dropping outside their tray.
 */
export const startChipPointerDrag = ({
	event,
	sourceEl,
	sourceKey,
	source,
	onDragChange,
	onDrop,
}: {
	event: React.PointerEvent<HTMLElement>;
	sourceEl: HTMLElement;
	sourceKey: string;
	source: ChipDragSource;
	onDragChange: (dragging: boolean) => void;
	onDrop: (source: ChipDragSource, target: ChipDropTarget) => void;
}) => {
	if (event.button !== 0 || event.pointerType === "touch") return;
	const targetNode = event.target as HTMLElement | null;
	if (targetNode?.closest('[data-part="remove"]') !== null) return;

	const startX = event.clientX;
	const startY = event.clientY;
	const sourceGroupItem =
		source.path?.condition !== undefined ? source.path.item : undefined;

	let active = false;
	let ghost: HTMLElement | null = null;
	let offsetX = 0;
	let offsetY = 0;
	let currentHit: ResolvedHit | null = null;
	let prevCursor = "";

	const cleanup = () => {
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
		setHighlight(currentHit, false);
		currentHit = null;
		if (ghost !== null) {
			ghost.remove();
			ghost = null;
		}
		if (active) {
			document.body.style.cursor = prevCursor;
			onDragChange(false);
		}
	};

	const onMove = (moveEvent: PointerEvent) => {
		const dx = moveEvent.clientX - startX;
		const dy = moveEvent.clientY - startY;
		if (!active) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
			active = true;
			const rect = sourceEl.getBoundingClientRect();
			offsetX = startX - rect.left;
			offsetY = startY - rect.top;
			ghost = createGhost(sourceEl, rect);
			prevCursor = document.body.style.cursor;
			document.body.style.cursor = "grabbing";
			onDragChange(true);
		}
		moveEvent.preventDefault();
		if (ghost !== null) {
			ghost.style.left = `${moveEvent.clientX - offsetX}px`;
			ghost.style.top = `${moveEvent.clientY - offsetY}px`;
		}
		const nextHit = hitTargetAt(
			moveEvent.clientX,
			moveEvent.clientY,
			sourceKey,
			sourceGroupItem,
		);
		if (nextHit?.element !== currentHit?.element) {
			setHighlight(currentHit, false);
			setHighlight(nextHit, true);
			currentHit = nextHit;
		}
	};

	const onUp = (upEvent: PointerEvent) => {
		const wasActive = active;
		const hit = currentHit;
		cleanup();
		if (!wasActive) return;
		// Suppress the click that follows pointerup so the chip's picker doesn't open.
		const swallowClick = (clickEvent: MouseEvent) => {
			clickEvent.preventDefault();
			clickEvent.stopPropagation();
		};
		window.addEventListener("click", swallowClick, {
			capture: true,
			once: true,
		});
		window.setTimeout(
			() => window.removeEventListener("click", swallowClick, true),
			100,
		);

		if (hit !== null) {
			onDrop(source, hit.entry.target);
			return;
		}
		if (
			sourceGroupItem !== undefined &&
			!isOverOwnGroup(upEvent.clientX, upEvent.clientY, sourceGroupItem)
		) {
			onDrop(source, { kind: "top" });
		}
	};

	const onCancel = () => {
		cleanup();
	};

	window.addEventListener("pointermove", onMove);
	window.addEventListener("pointerup", onUp);
	window.addEventListener("pointercancel", onCancel);
};
