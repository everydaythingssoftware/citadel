// Generates a Calibre library at Citadel's latest supported schema version (v28),
// initialized directly from `crates/libcalibre/src/sql/` so it never drifts.
//
// Usage:
//   bun run fixtures:library [-- --size small|large|xl] [--books N] [--seed N] [--output <dir>] [--all-files] [--reset]
import { Database } from "bun:sqlite";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { checkout } from "../dev/worktree";
import { buildCoverPng, buildEpub } from "./files";
import {
	ADJECTIVES,
	authorSortName,
	createRng,
	DEFAULT_FIXTURE_SEED,
	DEFAULT_FIXTURE_SIZE,
	deterministicUuid,
	FIRST_NAMES,
	type FixtureSize,
	isFixtureSize,
	LANGUAGES,
	LAST_NAMES,
	NOUNS,
	PUBLISHERS,
	resolveFixtureSpec,
	sanitizePathComponent,
	SERIES_SUFFIXES,
	syntheticIsbn13,
	TAGS,
	titleSort,
} from "./presets";

const SCHEMA_VERSION = 28;
const ANCHOR_MS = Date.parse("2026-09-21T12:00:00Z");
const TIMESPAN_DAYS = 365 * 3;

const formatTimestamp = (ms: number): string =>
	new Date(ms).toISOString().replace("T", " ").replace("Z", "+00:00");

const pick = <T>(items: readonly T[], rng: () => number): T =>
	items[Math.floor(rng() * items.length)] as T;

const buildAuthors = (count: number, rng: () => number): string[] => {
	const result: string[] = [];
	const seen = new Set<string>();
	let suffix = 1;
	while (result.length < count) {
		const base = `${pick(FIRST_NAMES, rng)} ${pick(LAST_NAMES, rng)}`;
		const name = seen.has(base) ? `${base} ${++suffix}` : base;
		if (!seen.has(name)) {
			seen.add(name);
			result.push(name);
		}
	}
	return result;
};

const buildSeries = (count: number, rng: () => number): string[] => {
	const result: string[] = [];
	const seen = new Set<string>();
	let suffix = 1;
	while (result.length < count) {
		const base = `The ${pick(ADJECTIVES, rng)} ${pick(NOUNS, rng)} ${pick(SERIES_SUFFIXES, rng)}`;
		const name = seen.has(base) ? `${base} ${++suffix}` : base;
		if (!seen.has(name)) {
			seen.add(name);
			result.push(name);
		}
	}
	return result;
};

const buildTitle = (index: number, rng: () => number): string => {
	const pattern = index % 4;
	const adj = pick(ADJECTIVES, rng);
	const noun = pick(NOUNS, rng);
	const noun2 = pick(NOUNS, rng);
	if (pattern === 0) return `The ${adj} ${noun}`;
	if (pattern === 1) return `${adj} ${noun}`;
	if (pattern === 2) return `The ${noun} of ${adj} ${noun2}`;
	return `A ${adj} ${noun}`;
};

export interface GeneratedLibrarySummary {
	outputDir: string;
	schemaVersion: number;
	books: number;
	authors: number;
	series: number;
	filesWritten: number;
	firstBook: { title: string; author: string; isbn: string };
}

export function generateLibrary(options: {
	repoRoot: string;
	outputDir: string;
	size?: FixtureSize;
	books?: number;
	seed?: number;
	allFiles?: boolean;
	reset?: boolean;
}): GeneratedLibrarySummary {
	const spec = resolveFixtureSpec({
		size: options.size,
		books: options.books,
		seed: options.seed,
		allFiles: options.allFiles,
	});
	const outputDir = path.resolve(options.outputDir);
	const dbPath = path.join(outputDir, "metadata.db");

	if (existsSync(outputDir)) {
		if (!options.reset && existsSync(dbPath)) {
			throw new Error(
				`Library already exists at ${outputDir}. Pass --reset to overwrite it.`,
			);
		}
		if (options.reset) {
			rmSync(outputDir, { recursive: true, force: true });
		}
	}
	mkdirSync(outputDir, { recursive: true });

	const sqlDir = path.join(
		options.repoRoot,
		"crates",
		"libcalibre",
		"src",
		"sql",
	);
	const v26Sql = readFileSync(path.join(sqlDir, "v26.sql"), "utf8");
	const v26To27Sql = readFileSync(path.join(sqlDir, "v26_to_v27.sql"), "utf8");
	const v27To28Sql = readFileSync(path.join(sqlDir, "v27_to_v28.sql"), "utf8");
	const customValSql = readFileSync(
		path.join(sqlDir, "custom_column_value.sql"),
		"utf8",
	);

	const rng = createRng(spec.seed);
	const db = new Database(dbPath);
	try {
		db.run("PRAGMA journal_mode = OFF;");
		db.run("PRAGMA synchronous = OFF;");
		db.run("PRAGMA temp_store = MEMORY;");
		db.function("title_sort", (text: unknown) =>
			titleSort(typeof text === "string" ? text : ""),
		);
		db.function("uuid4", () => deterministicUuid(rng));

		db.run(v26Sql);
		db.run(v26To27Sql);
		db.run(v27To28Sql);
		db.run(`PRAGMA user_version = ${SCHEMA_VERSION};`);
		db.query("INSERT INTO library_id (uuid) VALUES (?);").run(
			deterministicUuid(rng),
		);

		// Create Citadel's default `#read` boolean custom column so read/unread filters work out of the box.
		db.query(
			`INSERT INTO custom_columns (id, label, name, datatype, mark_for_delete, editable, display, is_multiple, normalized)
       VALUES (1, 'read', 'Read', 'bool', 0, 1, '{}', 0, 0);`,
		).run();
		db.run(
			customValSql
				.replaceAll("{n}", "1")
				.replaceAll("{value_type}", "BOOL")
				.replaceAll("{collate}", ""),
		);

		const authorNames = buildAuthors(spec.authors, rng);
		const seriesNames = buildSeries(spec.series, rng);
		const seriesCounters = new Array<number>(seriesNames.length).fill(0);

		let firstBook = { title: "", author: "", isbn: "" };
		let filesWritten = 0;

		const insertAuthor = db.prepare(
			"INSERT INTO authors (id, name, sort, link) VALUES (?, ?, ?, '');",
		);
		const insertSeries = db.prepare(
			"INSERT INTO series (id, name, sort, link) VALUES (?, ?, ?, '');",
		);
		const insertTag = db.prepare(
			"INSERT INTO tags (id, name, link) VALUES (?, ?, '');",
		);
		const insertPublisher = db.prepare(
			"INSERT INTO publishers (id, name, sort, link) VALUES (?, ?, ?, '');",
		);
		const insertLanguage = db.prepare(
			"INSERT INTO languages (id, lang_code, link) VALUES (?, ?, '');",
		);
		const insertBook = db.prepare(
			`INSERT INTO books (id, title, sort, timestamp, pubdate, series_index, author_sort, path, uuid, has_cover, last_modified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
		);
		const insertBookAuthor = db.prepare(
			"INSERT INTO books_authors_link (book, author) VALUES (?, ?);",
		);
		const insertBookSeries = db.prepare(
			"INSERT INTO books_series_link (book, series) VALUES (?, ?);",
		);
		const insertBookTag = db.prepare(
			"INSERT INTO books_tags_link (book, tag) VALUES (?, ?);",
		);
		const insertBookPublisher = db.prepare(
			"INSERT INTO books_publishers_link (book, publisher) VALUES (?, ?);",
		);
		const insertBookLang = db.prepare(
			"INSERT INTO books_languages_link (book, lang_code, item_order) VALUES (?, ?, 0);",
		);
		const insertComment = db.prepare(
			"INSERT INTO comments (book, text) VALUES (?, ?);",
		);
		const insertIdentifier = db.prepare(
			"INSERT INTO identifiers (book, type, val) VALUES (?, 'isbn', ?);",
		);
		const insertData = db.prepare(
			"INSERT INTO data (book, format, uncompressed_size, name) VALUES (?, 'EPUB', ?, 'book');",
		);
		const insertRead = db.prepare(
			"INSERT INTO custom_column_1 (book, value) VALUES (?, 1);",
		);

		const uniqueLanguages = [...new Set(LANGUAGES)];

		const populate = db.transaction(() => {
			for (let i = 0; i < authorNames.length; i++) {
				const name = authorNames[i] as string;
				insertAuthor.run(i + 1, name, authorSortName(name));
			}
			for (let i = 0; i < seriesNames.length; i++) {
				const name = seriesNames[i] as string;
				insertSeries.run(i + 1, name, titleSort(name));
			}
			for (let i = 0; i < TAGS.length; i++) {
				insertTag.run(i + 1, TAGS[i] as string);
			}
			for (let i = 0; i < PUBLISHERS.length; i++) {
				const name = PUBLISHERS[i] as string;
				insertPublisher.run(i + 1, name, name);
			}
			for (let i = 0; i < uniqueLanguages.length; i++) {
				insertLanguage.run(i + 1, uniqueLanguages[i] as string);
			}

			for (let bookId = 1; bookId <= spec.books; bookId++) {
				const title = buildTitle(bookId - 1, rng);
				const primaryAuthorIdx = Math.floor(rng() * authorNames.length);
				const primaryAuthor = authorNames[primaryAuthorIdx] as string;
				const hasSecondAuthor = authorNames.length > 1 && rng() < 0.12;
				const secondAuthorIdx = hasSecondAuthor
					? (primaryAuthorIdx +
							1 +
							Math.floor(rng() * (authorNames.length - 1))) %
						authorNames.length
					: -1;

				const inSeries = seriesNames.length > 0 && rng() < 0.4;
				const seriesIdx = inSeries
					? Math.floor(rng() * seriesNames.length)
					: -1;
				const seriesNumber =
					seriesIdx >= 0 ? (seriesCounters[seriesIdx] ?? 0) + 1 : 1.0;
				if (seriesIdx >= 0) seriesCounters[seriesIdx] = seriesNumber;

				const daysAgo = Math.floor(rng() * TIMESPAN_DAYS);
				const addedMs = ANCHOR_MS - daysAgo * 86_400_000;
				const pubYearsAgo = 1 + Math.floor(rng() * 40);
				const pubMs = ANCHOR_MS - pubYearsAgo * 365 * 86_400_000;
				const timestamp = formatTimestamp(addedMs);
				const pubdate = formatTimestamp(pubMs);

				const authorFolder = sanitizePathComponent(primaryAuthor);
				const bookFolder = `${sanitizePathComponent(title)} (${bookId})`;
				const relPath = `${authorFolder}/${bookFolder}`;
				const writeFiles = bookId <= spec.filesLimit;
				const isbn = syntheticIsbn13(bookId);
				const description = `${title} by ${primaryAuthor} — generated sample entry #${bookId} for Citadel development.`;

				if (bookId === 1) {
					firstBook = { title, author: primaryAuthor, isbn };
				}

				insertBook.run(
					bookId,
					title,
					titleSort(title),
					timestamp,
					pubdate,
					seriesNumber,
					authorSortName(primaryAuthor),
					relPath,
					deterministicUuid(rng),
					writeFiles ? 1 : 0,
					timestamp,
				);

				insertBookAuthor.run(bookId, primaryAuthorIdx + 1);
				if (secondAuthorIdx >= 0) {
					insertBookAuthor.run(bookId, secondAuthorIdx + 1);
				}
				if (seriesIdx >= 0) {
					insertBookSeries.run(bookId, seriesIdx + 1);
				}

				const tagCount = 1 + Math.floor(rng() * 3);
				const usedTags = new Set<number>();
				for (let t = 0; t < tagCount; t++) {
					const tagId = 1 + Math.floor(rng() * TAGS.length);
					if (!usedTags.has(tagId)) {
						usedTags.add(tagId);
						insertBookTag.run(bookId, tagId);
					}
				}

				const publisherId = 1 + Math.floor(rng() * PUBLISHERS.length);
				insertBookPublisher.run(bookId, publisherId);

				const langCode = pick(LANGUAGES, rng);
				const langId = uniqueLanguages.indexOf(langCode) + 1;
				insertBookLang.run(bookId, langId);

				insertComment.run(bookId, description);
				insertIdentifier.run(bookId, isbn);

				if (rng() < 0.3) {
					insertRead.run(bookId);
				}

				if (writeFiles) {
					const absBookDir = path.join(outputDir, authorFolder, bookFolder);
					mkdirSync(absBookDir, { recursive: true });
					const coverPng = buildCoverPng(bookId - 1, {
						title,
						author: primaryAuthor,
						series:
							seriesIdx >= 0
								? `${seriesNames[seriesIdx]} #${seriesNumber}`
								: undefined,
					});
					const epub = buildEpub({
						title,
						author: primaryAuthor,
						isbn,
						description,
						language: langCode === "eng" ? "en" : langCode,
						coverPng,
					});
					writeFileSync(path.join(absBookDir, "book.epub"), epub);
					writeFileSync(path.join(absBookDir, "cover.jpg"), coverPng);
					insertData.run(bookId, epub.length);
					filesWritten++;
				} else {
					insertData.run(bookId, 4096);
				}
			}
		});

		populate();
		db.run("PRAGMA journal_mode = DELETE;");
		return {
			outputDir,
			schemaVersion: SCHEMA_VERSION,
			books: spec.books,
			authors: authorNames.length,
			series: seriesNames.length,
			filesWritten,
			firstBook,
		};
	} finally {
		db.close();
	}
}

const parseArgs = (argv: string[]) => {
	let size: FixtureSize = DEFAULT_FIXTURE_SIZE;
	let books: number | undefined;
	let seed = DEFAULT_FIXTURE_SEED;
	let output: string | undefined;
	let allFiles = false;
	let reset = false;

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--size" && argv[i + 1]) {
			const val = argv[++i] as string;
			if (!isFixtureSize(val)) {
				throw new Error(`Unknown --size "${val}" (use small, large, or xl)`);
			}
			size = val;
		} else if (arg === "--books" && argv[i + 1]) {
			books = Number(argv[++i]);
			if (!Number.isInteger(books) || books < 1) {
				throw new Error("--books must be a positive integer");
			}
		} else if (arg === "--seed" && argv[i + 1]) {
			seed = Number(argv[++i]);
			if (!Number.isInteger(seed)) {
				throw new Error("--seed must be an integer");
			}
		} else if (arg === "--output" && argv[i + 1]) {
			output = argv[++i];
		} else if (arg === "--all-files") {
			allFiles = true;
		} else if (arg === "--reset") {
			reset = true;
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				"Usage: bun run fixtures:library [-- --size small|large|xl] [--books N] [--seed N] [--output <dir>] [--all-files] [--reset]",
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown option: ${arg}`);
		}
	}
	return { size, books, seed, output, allFiles, reset };
};

if (import.meta.main) {
	const parsed = parseArgs(process.argv.slice(2));
	const at = checkout();
	const outputDir = parsed.output ?? path.join(at.stateDir, "library");
	const started = performance.now();
	const summary = generateLibrary({
		repoRoot: at.root,
		outputDir,
		size: parsed.size,
		books: parsed.books,
		seed: parsed.seed,
		allFiles: parsed.allFiles,
		reset: parsed.reset,
	});
	const elapsed = Math.round(performance.now() - started);
	console.log(
		`[fixtures] generated v${summary.schemaVersion} library at ${summary.outputDir} (${summary.books} books, ${summary.authors} authors, ${summary.series} series, ${summary.filesWritten} with files) in ${elapsed}ms`,
	);
}
