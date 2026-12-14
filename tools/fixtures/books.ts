// Generates a folder of loose, ready-to-import EPUB and PDF sample books for
// testing Add Book, drag-and-drop, uploads, and duplicate detection.
//
// Usage:
//   bun run fixtures:books [-- --output <dir>] [--reset]
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkout } from "../dev/worktree";
import { buildCoverPng, buildEpub, buildPdf } from "./files";
import { LOOSE_SAMPLE_BOOKS, syntheticIsbn13 } from "./presets";

/** Reads book #1 from a generated library if present so duplicate detection matches title, author, and ISBN. */
const readFirstLibraryBook = (
	libraryDir?: string,
): { title: string; author: string; isbn: string } => {
	const fallback = {
		title: "The Hidden Atlas",
		author: "Arthur Fairchild",
		isbn: syntheticIsbn13(1),
	};
	if (!libraryDir) return fallback;
	const dbPath = path.join(libraryDir, "metadata.db");
	if (!existsSync(dbPath)) return fallback;
	try {
		const db = new Database(dbPath, { readonly: true });
		try {
			const row = db
				.query(
					`SELECT b.title,
            (SELECT a.name FROM books_authors_link l JOIN authors a ON a.id = l.author WHERE l.book = b.id ORDER BY l.id LIMIT 1) AS author,
            (SELECT i.val FROM identifiers i WHERE i.book = b.id AND i.type = 'isbn' LIMIT 1) AS isbn
           FROM books b ORDER BY b.id LIMIT 1`,
				)
				.get() as {
				title?: string;
				author?: string;
				isbn?: string;
			} | null;
			if (row?.title && row.author) {
				return {
					title: row.title,
					author: row.author,
					isbn: row.isbn ?? fallback.isbn,
				};
			}
		} finally {
			db.close();
		}
	} catch {
		return fallback;
	}
	return fallback;
};

export function generateSampleBooks(options: {
	outputDir: string;
	libraryDir?: string;
	duplicate?: { title: string; author: string; isbn: string };
	reset?: boolean;
}): { outputDir: string; count: number } {
	const outputDir = path.resolve(options.outputDir);
	if (existsSync(outputDir) && options.reset) {
		rmSync(outputDir, { recursive: true, force: true });
	}
	mkdirSync(outputDir, { recursive: true });

	let count = 0;
	for (const book of LOOSE_SAMPLE_BOOKS) {
		const target = path.join(outputDir, book.filename);
		if (book.format === "pdf") {
			writeFileSync(target, buildPdf(book));
		} else {
			writeFileSync(
				target,
				buildEpub({
					title: book.title,
					author: book.author,
					isbn: book.isbn,
					description: book.description,
					coverPng: buildCoverPng(book.paletteIndex, {
						title: book.title,
						author: book.author,
					}),
				}),
			);
		}
		count++;
	}

	const dup = options.duplicate ?? readFirstLibraryBook(options.libraryDir);
	const dupName = `Duplicate - ${dup.title}.epub`;
	writeFileSync(
		path.join(outputDir, dupName),
		buildEpub({
			title: dup.title,
			author: dup.author,
			isbn: dup.isbn,
			description:
				"Intentional duplicate of book #1 for testing duplicate detection.",
			coverPng: buildCoverPng(0, { title: dup.title, author: dup.author }),
		}),
	);
	count++;

	return { outputDir, count };
}

if (import.meta.main) {
	const argv = process.argv.slice(2);
	let output: string | undefined;
	let libraryDir: string | undefined;
	let reset = false;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--output" && argv[i + 1]) {
			output = argv[++i];
		} else if (argv[i] === "--library" && argv[i + 1]) {
			libraryDir = argv[++i];
		} else if (argv[i] === "--reset") {
			reset = true;
		} else if (argv[i] === "--help" || argv[i] === "-h") {
			console.log(
				"Usage: bun run fixtures:books [-- --output <dir>] [--library <dir>] [--reset]",
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown option: ${argv[i]}`);
		}
	}
	const at = checkout();
	const outputDir = output ?? path.join(at.stateDir, "sample-books");
	const result = generateSampleBooks({
		outputDir,
		libraryDir: libraryDir ?? path.join(at.stateDir, "library"),
		reset,
	});
	console.log(
		`[fixtures] wrote ${result.count} sample books (EPUBs, PDF, and duplicate) to ${result.outputDir}`,
	);
}
