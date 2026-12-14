import { describe, expect, it } from "vitest";
import {
	LIST_ROW_OPENED,
	listBehindCarried,
	listBehindOf,
	opensInThisTab,
	parseListRowOpened,
	returnedRowId,
	serializeListRowOpened,
} from "./list-return";

describe("listBehindOf", () => {
	it("reads how many entries back the list is", () => {
		expect(listBehindOf({ listBehind: 1 })).toBe(1);
		expect(listBehindOf({ listBehind: 2, __TSR_index: 7 })).toBe(2);
		expect(listBehindOf({ listBehind: 1000 })).toBe(1000);
	});

	it("reads no list behind from anything else", () => {
		for (const state of [
			undefined,
			null,
			{},
			{ listBehind: 0 },
			{ listBehind: -1 },
			{ listBehind: 1.5 },
			{ listBehind: "1" },
			{ listBehind: Number.NaN },
			{ listBehind: 1001 },
		]) {
			expect(listBehindOf(state)).toBeUndefined();
		}
	});
});

describe("listBehindCarried", () => {
	it("keeps the number on an entry that replaces this one", () => {
		expect(listBehindCarried(1, true)).toBe(1);
		expect(listBehindCarried(3, true)).toBe(3);
	});

	it("puts the list one further back on an entry that adds one", () => {
		expect(listBehindCarried(1, false)).toBe(2);
		expect(listBehindCarried(3, false)).toBe(4);
	});

	it("leaves a page with no list behind it without one", () => {
		expect(listBehindCarried(undefined, true)).toBeUndefined();
		expect(listBehindCarried(undefined, false)).toBeUndefined();
	});
});

describe("opensInThisTab", () => {
	it("is a plain click, or the key that presses a link", () => {
		expect(opensInThisTab({ button: 0 })).toBe(true);
		expect(opensInThisTab({})).toBe(true);
	});

	it("is not a click that asks for another tab, window or download", () => {
		for (const click of [
			{ button: 0, metaKey: true },
			{ button: 0, ctrlKey: true },
			{ button: 0, shiftKey: true },
			{ button: 0, altKey: true },
			{ button: 1 },
		]) {
			expect(opensInThisTab(click)).toBe(false);
		}
	});
});

describe("returnedRowId", () => {
	const opened = { listPath: "/authors", entryKey: "entry-1", rowId: "73" };

	it("names the row when the list comes back at its own entry", () => {
		expect(returnedRowId(opened, "/authors", "entry-1")).toBe("73");
	});

	it("names no row when the list is another one, or another visit", () => {
		expect(returnedRowId(opened, "/series", "entry-1")).toBeNull();
		expect(returnedRowId(opened, "/authors", "entry-2")).toBeNull();
		expect(returnedRowId(null, "/authors", "entry-1")).toBeNull();
	});
});

describe("LIST_ROW_OPENED", () => {
	it("leaves the list one entry behind the page it opens", () => {
		expect(listBehindOf(LIST_ROW_OPENED)).toBe(1);
	});
});

describe("parseListRowOpened / serializeListRowOpened", () => {
	it("round-trips a valid record for sessionStorage across reloads", () => {
		const opened = { listPath: "/series", entryKey: "k-42", rowId: "12" };
		expect(parseListRowOpened(serializeListRowOpened(opened))).toEqual(opened);
	});

	it("ignores null, malformed JSON, and incomplete objects", () => {
		for (const raw of [
			null,
			"",
			"{not json",
			"null",
			"{}",
			JSON.stringify({ listPath: "/series", entryKey: "k" }),
			JSON.stringify({ listPath: "/series", entryKey: "k", rowId: 12 }),
		]) {
			expect(parseListRowOpened(raw)).toBeNull();
		}
	});
});
