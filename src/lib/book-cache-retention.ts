/**
 * Recent book pages, kept by their filter key so going Back or Forward to a
 * page visited before finds its books without an IPC round trip.
 *
 * The store keeps one cache current; the ones left behind wait here until
 * their page comes back. A page of books holds 100 books, so only a handful
 * are worth keeping: past the limit the least recently used goes. Plain
 * data-in/data-out, so the policy is testable without the store.
 */

import type { PagedBookCache } from "@/lib/book-page-cache";

/**
 * How many pages to keep. A page only stores the 100-book pages that were
 * fetched, so eight is a few thousand books' worth of records at worst —
 * enough to cover a visit out and back through several subjects and shelves.
 */
export const BOOK_CACHE_RETENTION_LIMIT = 8;

export interface BookCacheRetention {
	/**
	 * The recent cache for `key`, if one is kept; it stops being kept, as it
	 * is about to be the current one again.
	 */
	take(key: string): PagedBookCache | undefined;
	/** Keeps `cache` as the most recent; unresolved caches are not worth it. */
	retain(cache: PagedBookCache): void;
	drop(key: string): void;
	clear(): void;
	/** The keys kept, least to most recently used. */
	keys(): string[];
}

/** A cache with books to show: a resolved total, or pages already fetched. */
const worthKeeping = (cache: PagedBookCache): boolean =>
	cache.total !== null || cache.pages.size > 0;

export const createBookCacheRetention = (
	limit: number = BOOK_CACHE_RETENTION_LIMIT,
): BookCacheRetention => {
	// Insertion order is use order: the oldest is first.
	const kept = new Map<string, PagedBookCache>();
	return {
		take: (key) => {
			const cache = kept.get(key);
			if (cache !== undefined) kept.delete(key);
			return cache;
		},
		retain: (cache) => {
			kept.delete(cache.key);
			if (!worthKeeping(cache)) return;
			kept.set(cache.key, cache);
			while (kept.size > limit) {
				const oldest = kept.keys().next().value;
				if (oldest === undefined) return;
				kept.delete(oldest);
			}
		},
		drop: (key) => {
			kept.delete(key);
		},
		clear: () => {
			kept.clear();
		},
		keys: () => [...kept.keys()],
	};
};
