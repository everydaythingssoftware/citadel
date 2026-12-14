import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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

describe("file builders", () => {
	it("generates valid PNG, EPUB, and PDF buffers", () => {
		const png = buildCoverPng(3, {
			title: "The Glass Compass",
			author: "Elena Vance",
		});
		const otherPng = buildCoverPng(3, {
			title: "Silent Harbor",
			author: "Marcus Galloway",
		});
		expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
		expect(png.equals(otherPng)).toBe(false);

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
	it("builds a v28 metadata.db and loose sample books via bun", () => {
		const root = path.resolve(__dirname, "..", "..");
		const dir = makeTempDir();
		const libDir = path.join(dir, "lib");
		const booksDir = path.join(dir, "books");

		execFileSync(
			"bun",
			[
				path.join(root, "tools", "fixtures", "library.ts"),
				"--books",
				"40",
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
         const read = db.query("SELECT count(*) as c FROM custom_column_1").get().c;
         console.log(JSON.stringify({ v, books, read }));`,
			],
			{ cwd: root, encoding: "utf8" },
		);
		const parsed = JSON.parse(inspect.trim()) as {
			v: number;
			books: number;
			read: number;
		};
		expect(parsed.v).toBe(28);
		expect(parsed.books).toBe(40);
		expect(parsed.read).toBeGreaterThan(0);

		execFileSync(
			"bun",
			[path.join(root, "tools", "fixtures", "books.ts"), "--output", booksDir],
			{ cwd: root },
		);
		const files = readdirSync(booksDir);
		expect(files.some((f) => f.endsWith(".epub"))).toBe(true);
		expect(files.some((f) => f.endsWith(".pdf"))).toBe(true);
		expect(files.some((f) => f.startsWith("Duplicate - "))).toBe(true);
	});
});
