import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	cachedCoverPath,
	cachedEpubPath,
	fixtureCacheDir,
	readCachedBookAssets,
} from "./cache";
import { CURATED_BOOKS } from "./catalog";
import { buildCoverPng, buildEpub, buildPdf } from "./files";
import {
	FIXTURE_SIZES,
	resolveFixtureSpec,
	syntheticIsbn13,
	titleSort,
} from "./presets";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
	const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "citadel-fix-")));
	tempDirs.push(dir);
	return dir;
};

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe("presets", () => {
	it("exposes small (35-130), large (5k), and xl (55k) presets", () => {
		expect(FIXTURE_SIZES.small.books).toBeGreaterThanOrEqual(35);
		expect(FIXTURE_SIZES.small.books).toBeLessThanOrEqual(130);
		expect(FIXTURE_SIZES.large.books).toBe(5_000);
		expect(FIXTURE_SIZES.xl.books).toBe(55_000);
	});

	it("computes valid ISBN-13 check digits and title sort keys", () => {
		const isbn = syntheticIsbn13(42);
		expect(isbn).toMatch(/^978\d{10}$/);
		let sum = 0;
		for (let i = 0; i < 13; i++) {
			sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
		}
		expect(sum % 10).toBe(0);
		expect(titleSort("The Silent Harbor")).toBe("Silent Harbor, The");
		expect(titleSort("Clockwork")).toBe("Clockwork");
	});

	it("scales authors and series when --books overrides the preset", () => {
		const spec = resolveFixtureSpec({ books: 100, allFiles: true });
		expect(spec.books).toBe(100);
		expect(spec.filesLimit).toBe(100);
		expect(spec.authors).toBe(25);
	});
});

describe("curated catalog", () => {
	it("includes diacritics, Cyrillic, CJK, and UI edge cases", () => {
		expect(CURATED_BOOKS.some((b) => /[éèêëàçöüßøæ]/i.test(b.title))).toBe(
			true,
		);
		expect(CURATED_BOOKS.some((b) => /[\u0400-\u04ff]/.test(b.title))).toBe(
			true,
		);
		expect(CURATED_BOOKS.some((b) => /[\u3040-\u9fff]/.test(b.title))).toBe(
			true,
		);
		expect(CURATED_BOOKS.some((b) => /[\uac00-\ud7af]/.test(b.title))).toBe(
			true,
		);
		expect(CURATED_BOOKS.some((b) => b.hasCover === false)).toBe(true);
		expect(
			CURATED_BOOKS.some(
				(b) => b.formats?.length === 1 && b.formats[0] === "PDF",
			),
		).toBe(true);
		expect(
			CURATED_BOOKS.some(
				(b) => b.formats?.includes("EPUB") && b.formats?.includes("PDF"),
			),
		).toBe(true);
		expect(CURATED_BOOKS.some((b) => b.authors.length >= 4)).toBe(true);
		expect(CURATED_BOOKS.some((b) => b.title.length > 100)).toBe(true);
		expect(
			CURATED_BOOKS.some(
				(b) =>
					b.tags.length === 0 && b.publisher === null && b.description === null,
			),
		).toBe(true);
	});
});

describe("cache", () => {
	it("resolves OS-specific cache paths and reads cached assets", () => {
		expect(fixtureCacheDir("darwin", {}, "/Users/phil")).toBe(
			"/Users/phil/.cache/citadel-fixtures/gutenberg",
		);
		expect(
			fixtureCacheDir("linux", { XDG_CACHE_HOME: "/tmp/cache" }, "/home/phil"),
		).toBe("/tmp/cache/citadel-fixtures/gutenberg");
		expect(
			fixtureCacheDir(
				"win32",
				{ LOCALAPPDATA: String.raw`C:\Users\phil\AppData\Local` },
				String.raw`C:\Users\phil`,
			),
		).toBe(String.raw`C:\Users\phil\AppData\Local\citadel-fixtures\gutenberg`);

		const dir = makeTempDir();
		writeFileSync(cachedEpubPath(1342, dir), Buffer.from("epub-bytes"));
		writeFileSync(cachedCoverPath(1342, dir), Buffer.from("cover-bytes"));
		const hit = readCachedBookAssets(1342, dir);
		expect(hit.epub?.toString()).toBe("epub-bytes");
		expect(hit.cover?.toString()).toBe("cover-bytes");
		expect(readCachedBookAssets(999999, dir)).toEqual({
			epub: undefined,
			cover: undefined,
		});
	});
});

describe("file builders", () => {
	it("generates valid PNG (Latin, Cyrillic, CJK), EPUB, and PDF buffers", () => {
		const png = buildCoverPng(3, {
			title: "The Glass Compass",
			author: "Elena Vance",
		});
		const cyrillicPng = buildCoverPng(4, {
			title: "Война и мир",
			author: "Лев Николаевич Толстой",
		});
		const cjkPng = buildCoverPng(5, {
			title: "吾輩は猫である",
			author: "夏目 漱石",
		});
		expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
		expect(cyrillicPng.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
		expect(cjkPng.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
		expect(png.equals(cyrillicPng)).toBe(false);

		const epub = buildEpub({
			title: "The Glass Compass",
			author: "Elena Vance",
			isbn: syntheticIsbn13(1),
			coverPng: png,
		});
		expect(epub.subarray(0, 4).toString("hex")).toBe("504b0304"); // ZIP magic
		expect(epub.toString("utf8")).toContain("application/epub+zip");
		expect(epub.toString("utf8")).toContain("The Glass Compass");

		const pdf = buildPdf({ title: "Field Notes", author: "Marcus Galloway" });
		expect(pdf.toString("utf8")).toMatch(/^%PDF-1\.4/);
		expect(pdf.toString("utf8")).toContain("/Title (Field Notes)");
		expect(pdf.toString("utf8")).toContain("%%EOF");
	});
});

describe("CLI generators", () => {
	it("builds a v28 library with curated edge cases and loose sample books via bun", () => {
		const root = path.resolve(__dirname, "..", "..");
		const dir = makeTempDir();
		const libDir = path.join(dir, "lib");
		const booksDir = path.join(dir, "books");

		execFileSync(
			"bun",
			[
				path.join(root, "tools", "fixtures", "library.ts"),
				"--books",
				"55",
				"--no-cache",
				"--output",
				libDir,
			],
			{ cwd: root },
		);
		expect(existsSync(path.join(libDir, "metadata.db"))).toBe(true);

		const inspect = execFileSync(
			"bun",
			[
				"-e",
				`import { Database } from "bun:sqlite";
         const db = new Database(${JSON.stringify(path.join(libDir, "metadata.db"))}, { readonly: true });
         const v = db.query("PRAGMA user_version").get().user_version;
         const books = db.query("SELECT count(*) as c FROM books").get().c;
         const noCover = db.query("SELECT count(*) as c FROM books WHERE has_cover = 0").get().c;
         const pdfs = db.query("SELECT count(*) as c FROM data WHERE format = 'PDF'").get().c;
         const cyrillic = db.query("SELECT count(*) as c FROM books WHERE title = 'Война и мир'").get().c;
         const cjk = db.query("SELECT count(*) as c FROM books WHERE title = '吾輩は猫である'").get().c;
         const multiAuthor = db.query("SELECT count(*) as c FROM (SELECT book FROM books_authors_link GROUP BY book HAVING count(*) >= 4)").get().c;
         console.log(JSON.stringify({ v, books, noCover, pdfs, cyrillic, cjk, multiAuthor }));`,
			],
			{ cwd: root, encoding: "utf8" },
		);
		const parsed = JSON.parse(inspect.trim()) as {
			v: number;
			books: number;
			noCover: number;
			pdfs: number;
			cyrillic: number;
			cjk: number;
			multiAuthor: number;
		};
		expect(parsed.v).toBe(28);
		expect(parsed.books).toBe(55);
		expect(parsed.noCover).toBeGreaterThanOrEqual(1);
		expect(parsed.pdfs).toBeGreaterThanOrEqual(2);
		expect(parsed.cyrillic).toBe(1);
		expect(parsed.cjk).toBe(1);
		expect(parsed.multiAuthor).toBeGreaterThanOrEqual(1);

		execFileSync(
			"bun",
			[
				path.join(root, "tools", "fixtures", "books.ts"),
				"--output",
				booksDir,
				"--library",
				libDir,
			],
			{ cwd: root },
		);
		const files = readdirSync(booksDir);
		expect(files.some((f) => f.endsWith(".epub"))).toBe(true);
		expect(files.some((f) => f.endsWith(".pdf"))).toBe(true);
		expect(files).toContain("Duplicate - A Study in Scarlet.epub");
	});
});
