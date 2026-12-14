import { describe, expect, it } from "vitest";
import type { LibraryBook } from "@/bindings";
import { createBookCacheRetention } from "@/lib/book-cache-retention";
import { applyBookPage, emptyBookCache } from "@/lib/book-page-cache";

const book = (id: string): LibraryBook => ({ id }) as LibraryBook;

/** A cache for `key` with one fetched page, so it is worth keeping. */
const loaded = (key: string, generation = 1) =>
	applyBookPage(emptyBookCache(key, generation), {
		key,
		generation,
		pageIndex: 0,
		items: [book("1")],
		total: 1,
	});

describe("createBookCacheRetention", () => {
	it("takes back a kept cache, once", () => {
		const retention = createBookCacheRetention();
		const cache = loaded("a");
		retention.retain(cache);
		expect(retention.take("a")).toBe(cache);
		expect(retention.take("a")).toBeUndefined();
	});

	it("does not keep caches with nothing to show", () => {
		const retention = createBookCacheRetention();
		retention.retain(emptyBookCache("a", 1));
		expect(retention.keys()).toEqual([]);
	});

	it("drops the least recently used past the limit", () => {
		const retention = createBookCacheRetention(2);
		retention.retain(loaded("a"));
		retention.retain(loaded("b"));
		expect(retention.take("a")).toBeDefined();
		retention.retain(loaded("a", 2));
		retention.retain(loaded("c", 3));
		// b was the oldest after a was taken and re-kept.
		expect(retention.keys()).toEqual(["a", "c"]);
		expect(retention.take("b")).toBeUndefined();
	});

	it("re-keeping a key makes it the most recent", () => {
		const retention = createBookCacheRetention(2);
		retention.retain(loaded("a"));
		retention.retain(loaded("b"));
		retention.retain(loaded("a", 2));
		retention.retain(loaded("c", 3));
		expect(retention.keys()).toEqual(["a", "c"]);
	});

	it("replaces a kept cache for the same key with the newer one", () => {
		const retention = createBookCacheRetention();
		const first = loaded("a");
		const second = loaded("a", 2);
		retention.retain(first);
		retention.retain(second);
		expect(retention.take("a")).toBe(second);
	});

	it("drops and clears keys on request", () => {
		const retention = createBookCacheRetention();
		retention.retain(loaded("a"));
		retention.retain(loaded("b"));
		retention.drop("a");
		expect(retention.keys()).toEqual(["b"]);
		retention.clear();
		expect(retention.keys()).toEqual([]);
	});
});
