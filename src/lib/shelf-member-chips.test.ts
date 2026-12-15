import { describe, expect, it } from "vitest";
import {
	coverFan,
	leaveOutChip,
	MEMBER_CHIP,
	memberCount,
	memberDropOffers,
	memberRows,
	memberVerb,
	PUT_BACK,
} from "@/lib/shelf-member-chips";

const book = (id: string) => ({ id, title: `Book ${id}` });
const ids = (rows: { kind: string; book: { id: string } }[]) =>
	rows.map((row) => `${row.kind}:${row.book.id}`);

describe("member chips", () => {
	it("uses Always include / Exclude with rules, and Include on manual shelves", () => {
		expect(memberVerb(MEMBER_CHIP.included, true)).toBe("Always include");
		expect(memberVerb(MEMBER_CHIP.included, false)).toBe("Include");
		expect(memberVerb(MEMBER_CHIP.excluded, true)).toBe("Exclude");
		expect(memberVerb(MEMBER_CHIP.excluded, false)).toBe("Exclude");
		expect(memberCount(1)).toBe("1 book");
		expect(memberCount(3)).toBe("3 books");
	});

	it("keeps Include copy for putting left-out books back", () => {
		expect(PUT_BACK).toEqual({
			action: "Include",
			done: "Included",
			undo: "Include on Shelf",
		});
	});

	it("fans at most three covers, the middle one in front", () => {
		expect(coverFan(0)).toEqual([]);
		expect(coverFan(1)).toEqual([{ x: 0, rotate: 0, z: 1 }]);
		expect(coverFan(2).map((cover) => cover.rotate)).toEqual([-7, 6]);
		const three = coverFan(40);
		expect(three).toHaveLength(3);
		expect(three.map((cover) => cover.x)).toEqual([0, 6, 12]);
		expect(three[1]?.rotate).toBe(0);
		expect(Math.max(...three.map((cover) => cover.z))).toBe(three[1]?.z);
	});
});

describe("memberRows", () => {
	const none = new Set<string>();

	it("lists the books as the popover opened, then any added", () => {
		const rows = memberRows({
			openedWith: [book("1"), book("2")],
			current: [book("2"), book("1"), book("3")],
			removed: none,
			restoring: none,
		});
		expect(ids(rows)).toEqual(["book:1", "book:2", "book:3"]);
	});

	it("leaves an Undo row where a removed book stood", () => {
		const rows = memberRows({
			openedWith: [book("1"), book("2"), book("3")],
			current: [book("1"), book("3")],
			removed: new Set(["2"]),
			restoring: none,
		});
		expect(ids(rows)).toEqual(["book:1", "removed:2", "book:3"]);
	});

	it("shows the Undo row before the save lands, too", () => {
		const rows = memberRows({
			openedWith: [book("1")],
			current: [book("1")],
			removed: new Set(["1"]),
			restoring: none,
		});
		expect(ids(rows)).toEqual(["removed:1"]);
	});

	it("puts a book back in its place at once on Undo", () => {
		const rows = memberRows({
			openedWith: [book("1"), book("2")],
			current: [book("1")],
			removed: none,
			restoring: new Set(["2"]),
		});
		expect(ids(rows)).toEqual(["book:1", "book:2"]);
	});

	it("drops a book that went some other way", () => {
		const rows = memberRows({
			openedWith: [book("1"), book("2")],
			current: [book("1")],
			removed: none,
			restoring: none,
		});
		expect(ids(rows)).toEqual(["book:1"]);
	});
});

describe("drop chips while books are dragged", () => {
	const shelf = new Set(["a", "b", "c"]);
	const leftOutSet = new Set(["x"]);
	const offers = (dragged: string[]) =>
		memberDropOffers({
			dragged,
			onShelf: (id) => shelf.has(id),
			leftOut: (id) => leftOutSet.has(id),
		});

	it("offers only 'is none of' for books already on the shelf", () => {
		// The shelf's own grid: dropping on "is any of" would change nothing.
		expect(offers(["a"])).toEqual({ included: false, excluded: true });
		expect(offers(["a", "b"])).toEqual({ included: false, excluded: true });
	});

	it("offers 'is any of' for a book not on the shelf", () => {
		expect(offers(["x"])).toEqual({ included: true, excluded: false });
		expect(offers(["a", "z"])).toEqual({ included: true, excluded: true });
	});

	it("offers nothing between drags", () => {
		expect(offers([])).toEqual({ included: false, excluded: false });
	});
});

describe("the leave-out chip outside edit mode", () => {
	const page = {
		onShelf: false,
		editing: false,
		filtered: false,
		leftOut: 0,
		dropping: false,
	};
	it("is a drop target on a shelf only while books could be left out", () => {
		expect(leaveOutChip({ ...page, onShelf: true, dropping: true })).toBe(
			"drop",
		);
		expect(leaveOutChip({ ...page, onShelf: true })).toBeNull();
		expect(
			leaveOutChip({ ...page, onShelf: true, leftOut: 3, filtered: true }),
		).toBe("list");
	});
	it("lists books temporarily left out of a shelf", () => {
		expect(leaveOutChip({ ...page, onShelf: true, leftOut: 2 })).toBe("list");
		expect(
			leaveOutChip({ ...page, onShelf: true, leftOut: 2, dropping: true }),
		).toBe("list");
	});
	it("leaves edit mode's chips to edit mode", () => {
		expect(
			leaveOutChip({ ...page, onShelf: true, editing: true, dropping: true }),
		).toBeNull();
	});
	it("never offers itself over every book", () => {
		expect(leaveOutChip({ ...page, dropping: true })).toBeNull();
	});
	it("takes drops where filters narrow the page, and shows its books", () => {
		expect(leaveOutChip({ ...page, filtered: true, dropping: true })).toBe(
			"drop",
		);
		expect(leaveOutChip({ ...page, filtered: true })).toBeNull();
		expect(leaveOutChip({ ...page, leftOut: 2 })).toBe("list");
		expect(leaveOutChip({ ...page, leftOut: 2, dropping: true })).toBe("list");
	});
});
