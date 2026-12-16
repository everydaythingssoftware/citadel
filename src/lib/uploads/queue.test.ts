import { describe, expect, it } from "vitest";
import type { StagedUpload } from "@/lib/services/library";
import {
	bookRows,
	displayName,
	emptyQueue,
	isSending,
	itemsForFiles,
	newReadyRows,
	nextToUpload,
	type QueueAction,
	type QueueState,
	queueReducer,
	queueSections,
	RejectReason,
	readyItems,
	rejectionFor,
	reviewedFromStaged,
	reviewRows,
	summarize,
	UploadPhase,
	visibleItems,
} from "./queue";

const limits = { maxFileBytes: 100, chunkBytes: 10, reviewSeconds: 3600 };
const keys = () => {
	let n = 0;
	return () => `k${++n}`;
};
const reduce = (state: QueueState, ...actions: QueueAction[]) =>
	actions.reduce(queueReducer, state);
const staged = (overrides: Partial<StagedUpload> = {}): StagedUpload => ({
	id: "s1",
	fileName: "Moby-Dick.epub",
	size: 40,
	receivedBytes: 40,
	expiresAt: "2026-10-31T12:00:00Z",
	book: {
		format: "epub",
		title: "Moby-Dick; or, The Whale",
		authorNames: ["Herman Melville"],
		identifier: "urn:isbn:9780000000002",
		publisher: "Harper",
		language: "en",
		tags: ["Sea"],
		publicationDate: "1851-10-18",
		coverUrl: "/api/v0/uploads/s1/cover",
		matchKeys: { isbn: null, titleAuthors: null },
	},
	matches: [],
	...overrides,
});
const coverUrl = (id: string) =>
	`https://citadel.test/api/v0/uploads/${id}/cover`;

describe("upload queue", () => {
	it("names files without their extension", () => {
		expect(displayName("war-and-peace.illustrated.pdf")).toBe(
			"war-and-peace.illustrated",
		);
		expect(displayName(".hidden")).toBe(".hidden");
		expect(displayName("README")).toBe("README");
	});

	it("rejects files that aren't books, are empty, or exceed the limit", () => {
		expect(rejectionFor({ name: "a.EPUB", size: 10 }, limits)).toBeUndefined();
		expect(rejectionFor({ name: "a.azw3", size: 100 }, limits)).toBeUndefined();
		expect(rejectionFor({ name: "a.docx", size: 10 }, limits)).toBe(
			RejectReason.notABook,
		);
		expect(rejectionFor({ name: "a.pdf", size: 0 }, limits)).toBe(
			RejectReason.empty,
		);
		expect(rejectionFor({ name: "a.pdf", size: 101 }, limits)).toBe(
			RejectReason.tooLarge,
		);
		// Without limits yet, the server enforces the size.
		expect(
			rejectionFor({ name: "a.pdf", size: 10_000 }, undefined),
		).toBeUndefined();
	});

	it("queues picked files, rejected ones included", () => {
		const items = itemsForFiles(
			[new File(["abc"], "Walden.azw3"), new File([""], "x.txt")],
			limits,
			keys(),
		);
		expect(items).toMatchObject([
			{ key: "k1", name: "Walden", phase: UploadPhase.waiting, size: 3 },
			{ key: "k2", phase: UploadPhase.rejected, message: RejectReason.empty },
		]);
	});

	it("queues files on this computer by path, checking only their format", () => {
		const items = itemsForFiles(
			[
				{ path: "/books/Walden.epub", name: "Walden.epub" },
				{ path: "C:\\Books\\notes.docx", name: "notes.docx" },
			],
			limits,
			keys(),
		);
		expect(items).toMatchObject([
			{
				key: "k1",
				name: "Walden",
				path: "/books/Walden.epub",
				phase: UploadPhase.waiting,
				size: 0,
			},
			{
				key: "k2",
				phase: UploadPhase.rejected,
				message: RejectReason.notABook,
			},
		]);
		expect(items[0]?.file).toBeUndefined();
		expect(nextToUpload({ items })?.key).toBe("k1");
	});

	it("walks a file from waiting to added", () => {
		const [item] = itemsForFiles(
			[new File(["0123456789"], "Book.epub")],
			limits,
			keys(),
		);
		if (!item) throw new Error("no item");
		let state = reduce(emptyQueue, { type: "filesAdded", items: [item] });
		expect(nextToUpload(state)?.key).toBe("k1");
		state = reduce(
			state,
			{
				type: "started",
				key: "k1",
				upload: staged({ book: null, receivedBytes: 0, size: 10 }),
			},
			{ type: "progressed", key: "k1", sentBytes: 4 },
			{ type: "progressed", key: "k1", sentBytes: 3 },
		);
		expect(state.items[0]).toMatchObject({
			phase: UploadPhase.uploading,
			sentBytes: 4,
		});
		expect(nextToUpload(state)).toBeUndefined();
		expect(isSending(state)).toBe(true);
		state = reduce(state, { type: "sent", key: "k1" });
		expect(state.items[0]).toMatchObject({
			phase: UploadPhase.reading,
			sentBytes: 10,
		});
		expect(isSending(state)).toBe(false);
		state = reduce(state, {
			type: "received",
			key: "k1",
			upload: staged(),
			coverUrl,
		});
		expect(state.items[0]).toMatchObject({
			phase: UploadPhase.ready,
			name: "Moby-Dick; or, The Whale",
			coverUrl: "https://citadel.test/api/v0/uploads/s1/cover",
			expiresAt: "2026-10-31T12:00:00Z",
		});
		expect(readyItems(state)).toHaveLength(1);
		state = reduce(
			state,
			{ type: "adding", key: "k1" },
			{ type: "added", key: "k1" },
		);
		expect(visibleItems(state)).toEqual([]);
	});

	it("restores finished uploads it doesn't already have", () => {
		const state = reduce(
			emptyQueue,
			{
				type: "restored",
				uploads: [staged(), staged({ id: "s2", book: null })],
				coverUrl,
			},
			{ type: "restored", uploads: [staged()], coverUrl },
		);
		expect(state.items).toHaveLength(1);
		expect(state.items[0]).toMatchObject({
			uploadId: "s1",
			phase: UploadPhase.ready,
		});
		expect(state.items[0]?.file).toBeUndefined();
	});

	it("only retries failed uploads it still has the file for", () => {
		const restored = reduce(emptyQueue, {
			type: "restored",
			uploads: [staged()],
			coverUrl,
		});
		const key = restored.items[0]?.key ?? "";
		const failed = reduce(restored, {
			type: "failed",
			key,
			message: "dropped",
		});
		expect(reduce(failed, { type: "retried", key }).items[0]?.phase).toBe(
			UploadPhase.failed,
		);
	});

	it("forgets a lost upload so a retry starts over", () => {
		const [item] = itemsForFiles([new File(["abc"], "a.epub")], limits, keys());
		if (!item) throw new Error("no item");
		const state = reduce(
			emptyQueue,
			{ type: "filesAdded", items: [item] },
			{
				type: "started",
				key: "k1",
				upload: staged({ book: null, receivedBytes: 2, size: 3 }),
			},
			{ type: "failed", key: "k1", message: "expired", forget: true },
			{ type: "retried", key: "k1" },
		);
		expect(state.items[0]).toMatchObject({
			phase: UploadPhase.waiting,
			uploadId: undefined,
			sentBytes: 0,
			message: undefined,
		});
	});

	it("holds the queue while paused", () => {
		const items = itemsForFiles([new File(["a"], "a.epub")], limits, keys());
		const paused = reduce(
			emptyQueue,
			{ type: "filesAdded", items },
			{ type: "paused", key: "k1", message: "full" },
		);
		expect(nextToUpload(paused)).toBeUndefined();
		expect(nextToUpload(reduce(paused, { type: "resumed" }))?.key).toBe("k1");
	});

	it("summarizes progress across files still being sent", () => {
		const items = itemsForFiles(
			[new File(["0123456789"], "a.epub"), new File(["0123456789"], "b.epub")],
			limits,
			keys(),
		);
		const state = reduce(
			emptyQueue,
			{ type: "filesAdded", items },
			{
				type: "started",
				key: "k1",
				upload: staged({ book: null, receivedBytes: 0, size: 10 }),
			},
			{ type: "progressed", key: "k1", sentBytes: 5 },
		);
		expect(summarize(state)).toEqual({
			active: 2,
			ready: 0,
			progress: 0.25,
		});
		expect(summarize(emptyQueue)).toEqual({
			active: 0,
			ready: 0,
			progress: 1,
		});
	});

	it("turns a staged book into the metadata it's added with", () => {
		expect(reviewedFromStaged(staged().book ?? (undefined as never))).toEqual({
			title: "Moby-Dick; or, The Whale",
			authorNames: ["Herman Melville"],
			identifier: "urn:isbn:9780000000002",
			publisher: "Harper",
			language: "en",
			tags: ["Sea"],
			publicationDate: "1851-10-18",
		});
	});

	describe("books", () => {
		const ready = (
			key: string,
			format: string,
			matchKeys: { isbn: string | null; titleAuthors: string | null },
			matches: StagedUpload["matches"] = [],
		) => ({
			key,
			name: key,
			fileName: `${key}.${format}`,
			size: 1,
			sentBytes: 1,
			uploadId: key,
			phase: UploadPhase.ready,
			book: {
				...(staged().book as NonNullable<StagedUpload["book"]>),
				format,
				matchKeys,
			},
			matches,
		});
		const sameBook = { isbn: null, titleAuthors: "middlemarch|george eliot" };
		const match = {
			id: "9",
			title: "Walden",
			authorNames: ["Henry David Thoreau"],
			formats: ["PDF"],
			isbn: null,
			added: null,
			coverUrl: null,
			reason: "titleAndAuthor" as const,
		};

		it("makes one book of files in different formats with the same title and authors", () => {
			const state = {
				items: [
					ready("a", "mobi", sameBook),
					ready("b", "epub", sameBook),
					ready("c", "epub", sameBook),
				],
			};
			const rows = bookRows(state);
			expect(rows.map((row) => row.items.map((item) => item.key))).toEqual([
				["b", "a"],
				["c"],
			]);
			// The EPUB leads: its metadata and cover are the book's.
			expect(rows[0]?.lead.key).toBe("b");
		});

		it("groups by ISBN, and never a split file", () => {
			const isbn = { isbn: "9780141439549", titleAuthors: null };
			const state = {
				items: [
					ready("a", "epub", isbn),
					{ ...ready("b", "pdf", isbn), separate: true },
				],
			};
			expect(bookRows(state)).toHaveLength(2);
			expect(
				bookRows({
					items: [ready("a", "epub", isbn), ready("b", "pdf", isbn)],
				}),
			).toHaveLength(1);
		});

		it("puts possible duplicates last, to review, and leaves them out of the new books", () => {
			const none = { isbn: null, titleAuthors: null };
			const state = {
				items: [
					ready("walden", "epub", none, [match]),
					ready("kim", "epub", none),
				],
			};
			const sections = queueSections(state);
			expect(sections.books.map((row) => row.key)).toEqual(["kim"]);
			expect(sections.possibleDuplicates.map((row) => row.key)).toEqual([
				"walden",
			]);
			expect(reviewRows(state).map((row) => row.key)).toEqual([
				"kim",
				"walden",
			]);
			expect(newReadyRows(state).map((row) => row.key)).toEqual(["kim"]);
		});
	});
});
