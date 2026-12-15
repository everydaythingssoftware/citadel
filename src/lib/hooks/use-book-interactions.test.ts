import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryBook } from "@/bindings";
import {
	type BookActions,
	bookInteractionBindings,
} from "./use-book-interactions";

const book = { id: "1" } as LibraryBook;

const setup = () => {
	const actions = {
		onPress: vi.fn(),
		onContextMenu: vi.fn(),
		onDragStart: vi.fn(),
	} satisfies BookActions;
	const props = bookInteractionBindings(actions, { current: null })(book, 0);
	const attributes = new Set<string>();
	const target = {
		setAttribute: (name: string) => attributes.add(name),
		removeAttribute: (name: string) => attributes.delete(name),
		hasAttribute: (name: string) => attributes.has(name),
	};
	const pointer = (pointerType: string, x = 10, y = 10) =>
		({ pointerType, clientX: x, clientY: y, currentTarget: target }) as never;
	const click = () => props.onClick?.({ clientX: 10, clientY: 10 } as never);
	return { actions, props, pointer, click, target };
};

describe("book interactions on touch", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("opens the menu when a touch is held, and the release is not a tap", () => {
		const { actions, props, pointer, click } = setup();
		props.onPointerDown?.(pointer("touch"));
		vi.advanceTimersByTime(500);
		expect(actions.onContextMenu).toHaveBeenCalledTimes(1);
		props.onPointerUp?.(pointer("touch"));
		click();
		expect(actions.onPress).not.toHaveBeenCalled();
	});

	it("hands a held touch to onLongPress when one is given, without the menu", () => {
		const onLongPress = vi.fn();
		const actions = {
			onPress: vi.fn(),
			onContextMenu: vi.fn(),
			onLongPress,
			onDragStart: vi.fn(),
		} satisfies BookActions;
		const book = { id: "2" } as LibraryBook;
		const props = bookInteractionBindings(actions, { current: null })(book, 3);
		const target = {
			setAttribute: vi.fn(),
			removeAttribute: vi.fn(),
		};
		const pointer = (pointerType: string) =>
			({
				pointerType,
				clientX: 12,
				clientY: 18,
				currentTarget: target,
			}) as never;
		props.onPointerDown?.(pointer("touch"));
		vi.advanceTimersByTime(500);
		expect(onLongPress).toHaveBeenCalledTimes(1);
		expect(actions.onContextMenu).not.toHaveBeenCalled();
		expect(onLongPress.mock.calls[0]?.[1]).toBe(3);
		expect(onLongPress.mock.calls[0]?.[2]).toBe(book);
		props.onPointerUp?.(pointer("touch"));
		props.onClick?.({ clientX: 12, clientY: 18 } as never);
		expect(actions.onPress).not.toHaveBeenCalled();
	});

	it("marks the book while the hold runs, until the menu opens", () => {
		const { props, pointer, target } = setup();
		props.onPointerDown?.(pointer("touch"));
		expect(target.hasAttribute("data-holding")).toBe(true);
		vi.advanceTimersByTime(500);
		expect(target.hasAttribute("data-holding")).toBe(false);
	});

	it("unmarks the book when the touch lifts or moves away", () => {
		const { props, pointer, target } = setup();
		props.onPointerDown?.(pointer("touch"));
		props.onPointerUp?.(pointer("touch"));
		expect(target.hasAttribute("data-holding")).toBe(false);
		props.onPointerDown?.(pointer("touch"));
		props.onPointerMove?.(pointer("touch", 10, 40));
		expect(target.hasAttribute("data-holding")).toBe(false);
	});

	it("is a tap when the touch lifts sooner", () => {
		const { actions, props, pointer, click } = setup();
		props.onPointerDown?.(pointer("touch"));
		vi.advanceTimersByTime(200);
		props.onPointerUp?.(pointer("touch"));
		click();
		vi.advanceTimersByTime(500);
		expect(actions.onPress).toHaveBeenCalledTimes(1);
		expect(actions.onContextMenu).not.toHaveBeenCalled();
	});

	it("doesn't open the menu for a finger that moves away (a scroll)", () => {
		const { actions, props, pointer } = setup();
		props.onPointerDown?.(pointer("touch"));
		props.onPointerMove?.(pointer("touch", 10, 40));
		vi.advanceTimersByTime(500);
		expect(actions.onContextMenu).not.toHaveBeenCalled();
	});

	it("opens one menu when the browser also sends its own", () => {
		const { actions, props, pointer } = setup();
		props.onPointerDown?.(pointer("touch"));
		vi.advanceTimersByTime(500);
		props.onContextMenu?.({ preventDefault: vi.fn() } as never);
		expect(actions.onContextMenu).toHaveBeenCalledTimes(1);
	});

	it("leaves a press on a link inside the book to the link", () => {
		const { actions, props } = setup();
		const link = {};
		const fromLink = {
			pointerType: "touch",
			clientX: 10,
			clientY: 10,
			target: { closest: () => link },
			currentTarget: { contains: (node: unknown) => node === link },
		} as never;
		props.onPointerDown?.(fromLink);
		vi.advanceTimersByTime(500);
		props.onClick?.(fromLink);
		expect(actions.onContextMenu).not.toHaveBeenCalled();
		expect(actions.onPress).not.toHaveBeenCalled();
	});

	it("doesn't time a mouse press", () => {
		const { actions, props, pointer } = setup();
		props.onPointerDown?.(pointer("mouse"));
		vi.advanceTimersByTime(1000);
		expect(actions.onContextMenu).not.toHaveBeenCalled();
	});
});
