import { afterEach, describe, expect, it, vi } from "vitest";
import {
	chipDropKey,
	dragPreview,
	dragPreviewGrip,
	dragPreviewLayout,
	dragPreviewSlots,
	dropActionOf,
	isChipDropKey,
	isLayerLeaveOutKey,
	layerLeaveOutKey,
	PAGE_LEAVE_OUT_KEY,
	SHELF_DROP,
	shelfOfDropKey,
} from "@/lib/shelf-drop";
import {
	consumeRecentShelfDropTarget,
	setBooksDragging,
	setShelfDropTarget,
	startBooksDrag,
} from "@/stores/shelf-drop/store";

describe("drop keys", () => {
	it("names a sidebar row by its shelf", () => {
		expect(shelfOfDropKey("shelf-1")).toBe("shelf-1");
		expect(isChipDropKey("shelf-1")).toBe(false);
	});

	it("gives a shelf's chip a key of its own that still adds to the shelf", () => {
		const key = chipDropKey("shelf-1");
		expect(key).not.toBe("shelf-1");
		expect(isChipDropKey(key)).toBe(true);
		expect(shelfOfDropKey(key)).toBe("shelf-1");
		expect(dropActionOf(key)).toBe(SHELF_DROP.add);
		expect(dropActionOf("shelf-1")).toBe(SHELF_DROP.add);
	});

	it("gives the none-of chip a key that leaves books out of the shelf", () => {
		const key = chipDropKey("shelf-1", "excluded");
		expect(key).not.toBe(chipDropKey("shelf-1"));
		expect(isChipDropKey(key)).toBe(true);
		expect(shelfOfDropKey(key)).toBe("shelf-1");
		expect(dropActionOf(key)).toBe(SHELF_DROP.leaveOut);
	});

	it("gives a shelf's temporary Exclude chip a View filters key", () => {
		const key = layerLeaveOutKey("shelf-1");
		expect(key).not.toBe(chipDropKey("shelf-1", "excluded"));
		expect(isLayerLeaveOutKey(key)).toBe(true);
		expect(isLayerLeaveOutKey(chipDropKey("shelf-1", "excluded"))).toBe(false);
		expect(isChipDropKey(key)).toBe(true);
		expect(shelfOfDropKey(key)).toBe("shelf-1");
		expect(dropActionOf(key)).toBe(SHELF_DROP.leaveOut);
	});
});

describe("the page's own leave-out chip", () => {
	it("leaves books out, confirming the drop itself", () => {
		expect(dropActionOf(PAGE_LEAVE_OUT_KEY)).toBe(SHELF_DROP.leaveOut);
		expect(isChipDropKey(PAGE_LEAVE_OUT_KEY)).toBe(true);
	});
});

describe("browser drag preview", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("centers the grip on the front cover of the preview box", () => {
		const layout = dragPreviewLayout(48);
		expect(layout.grip).toEqual({
			x: layout.previewWidth / 2,
			y: layout.paddingTop + layout.coverHeight / 2,
		});
		expect(layout.grip.x).toBe(layout.paddingX + layout.coverWidth / 2);
		expect(dragPreviewGrip(48)).toEqual(layout.grip);
	});

	it("fans up to three covers with an upright front and back covers at 94% and ±10°", () => {
		expect(dragPreviewSlots(["/a.jpg", "/b.jpg", "/c.jpg", "/d.jpg"])).toEqual([
			{ src: "/a.jpg", angle: 0, offsetX: 0, scale: 1, zIndex: 3 },
			{ src: "/b.jpg", angle: -10, offsetX: -0.5, scale: 0.94, zIndex: 2 },
			{ src: "/c.jpg", angle: 10, offsetX: 0.5, scale: 0.94, zIndex: 1 },
		]);
		const two = dragPreviewSlots(["/a.jpg", "/b.jpg"]);
		expect(two.map((slot) => slot.angle)).toEqual([0, -10]);
		expect(two.map((slot) => slot.scale)).toEqual([1, 0.94]);
		const one = dragPreviewSlots(["/a.jpg"]);
		expect(one.map((slot) => slot.angle)).toEqual([0]);
		expect(one.map((slot) => slot.scale)).toEqual([1]);
	});

	it("turns missing covers into placeholders and resolves placeholder paintings", () => {
		const slots = dragPreviewSlots([null, "", "placeholder:2"]);
		expect(slots[0]?.src).toBeNull();
		expect(slots[1]?.src).toBeNull();
		expect(typeof slots[2]?.src).toBe("string");
		expect(slots[2]?.src).not.toBe("placeholder:2");
		expect(dragPreviewSlots(["  "]).map((slot) => slot.src)).toEqual([null]);
		expect(dragPreviewSlots([])).toHaveLength(1);
	});

	it("renders fanned covers with a subtle rim, shadow, and a badge at the front corner", () => {
		interface FakeElement {
			tagName: string;
			style: Record<string, string>;
			children: FakeElement[];
			textContent: string;
			src: string;
			attributes: Map<string, string>;
			setAttribute: (name: string, value: string) => void;
			getAttribute: (name: string) => string | null;
			append: (...nodes: FakeElement[]) => void;
		}
		const createElement = (tagName: string): FakeElement => {
			const attributes = new Map<string, string>();
			const element: FakeElement = {
				tagName,
				style: {},
				children: [],
				textContent: "",
				src: "",
				attributes,
				setAttribute: (name, value) => {
					attributes.set(name, value);
				},
				getAttribute: (name) => attributes.get(name) ?? null,
				append: (...nodes) => {
					element.children.push(...nodes);
				},
			};
			return element;
		};
		vi.stubGlobal("document", { createElement });

		const preview = dragPreview(
			["/a.jpg", null, "/c.jpg"],
			3,
			48,
		) as unknown as FakeElement;
		const covers = preview.children.filter(
			(child) => child.getAttribute("data-books-drag-cover") !== null,
		);
		expect(covers).toHaveLength(3);
		expect(covers.map((cover) => cover.style.transform)).toEqual([
			"rotate(0deg)",
			"rotate(-10deg) scale(0.94)",
			"rotate(10deg) scale(0.94)",
		]);
		expect(
			covers.every(
				(cover) =>
					cover.style.border === "none" &&
					cover.style.borderRadius === "3px" &&
					cover.style.boxShadow ===
						"0 4px 6px rgba(0, 0, 0, 0.28), inset 0 0 0 1px rgba(255, 255, 255, 0.2)" &&
					cover.style.transformOrigin === "50% 100%",
			),
		).toBe(true);
		const layout = dragPreviewLayout(48);
		expect(covers[0]?.style.top).toBe(`${layout.paddingTop}px`);
		expect(covers[1]?.tagName).toBe("div");
		const badge = preview.children.find(
			(child) => child.getAttribute("data-books-drag-cover") === null,
		);
		expect(badge?.textContent).toBe("3");
		expect(badge?.style.background).toBe("#ff3b30");
		expect(badge?.style.height).toBe("20px");
		expect(badge?.style.top).toBe(`${layout.paddingTop - 10}px`);
		expect(badge?.style.right).toBe(`${layout.paddingX - 10}px`);
		expect(
			preview.children.filter(
				(child) => child.getAttribute("data-books-drag-cover") === null,
			),
		).toHaveLength(1);
	});
});

describe("recent drop target across drag-end race", () => {
	it("keeps the hovered target when drag-end clears dragging before drop lands", () => {
		const key = chipDropKey("shelf-1", "excluded");
		startBooksDrag(["book-1"]);
		setShelfDropTarget(key);
		setBooksDragging(false);
		expect(consumeRecentShelfDropTarget()).toBe(key);
		expect(consumeRecentShelfDropTarget()).toBeNull();
	});

	it("clears the recent target if the pointer moved off before release", () => {
		const key = chipDropKey("shelf-1", "excluded");
		startBooksDrag(["book-1"]);
		setShelfDropTarget(key);
		setShelfDropTarget(null);
		setBooksDragging(false);
		expect(consumeRecentShelfDropTarget()).toBeNull();
	});
});
