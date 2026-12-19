// Generates a Calibre library at Citadel's latest supported schema version (v28),
// initialized directly from `crates/libcalibre/src/sql/` so it never drifts.
// Starts with curated public-domain classics, Unicode/Cyrillic/CJK entries, and
// UI edge cases, then fills remaining slots with deterministic generated books.
//
// Usage:
//   bun run fixtures:library [-- --size small|large|xl] [--books N] [--seed N] [--output <dir>] [--all-files] [--no-cache] [--reset]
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
import { fixtureCacheDir, readCachedBookAssets } from "./cache";
import { CURATED_BOOKS, type CuratedBook } from "./catalog";
import { buildCoverPng, buildEpub, buildPdf } from "./files";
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

const buildSyntheticAuthors = (
	count: number,
	existing: Set<string>,
	rng: () => number,
): string[] => {
	const result: string[] = [];
	let suffix = 1;
	while (result.length < count) {
		const base = `${pick(FIRST_NAMES, rng)} ${pick(LAST_NAMES, rng)}`;
		const name = existing.has(base) ? `${base} ${++suffix}` : base;
		if (!existing.has(name)) {
			existing.add(name);
			result.push(name);
		}
	}
	return result;
};

const buildSyntheticSeries = (
	count: number,
	existing: Set<string>,
	rng: () => number,
): string[] => {
	const result: string[] = [];
	let suffix = 1;
	while (result.length < count) {
		const base = `The ${pick(ADJECTIVES, rng)} ${pick(NOUNS, rng)} ${pick(SERIES_SUFFIXES, rng)}`;
		const name = existing.has(base) ? `${base} ${++suffix}` : base;
		if (!existing.has(name)) {
			existing.add(name);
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
	curatedBooks: number;
	cachedBooksUsed: number;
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
	useCache?: boolean;
	cacheDir?: string;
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
	const useCache = options.useCache !== false;
	const cacheDir = options.cacheDir ?? fixtureCacheDir();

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
			"INSERT INTO identifiers (book, type, val) VALUES (?, ?, ?);",
		);
		const insertData = db.prepare(
			"INSERT INTO data (book, format, uncompressed_size, name) VALUES (?, ?, ?, 'book');",
		);
		const insertRead = db.prepare(
			"INSERT INTO custom_column_1 (book, value) VALUES (?, 1);",
		);

		const authorIds = new Map<string, number>();
		const seriesIds = new Map<string, number>();
		const tagIds = new Map<string, number>();
		const publisherIds = new Map<string, number>();
		const languageIds = new Map<string, number>();

		const ensureAuthor = (name: string): number => {
			const existing = authorIds.get(name);
			if (existing !== undefined) return existing;
			const id = authorIds.size + 1;
			authorIds.set(name, id);
			insertAuthor.run(id, name, authorSortName(name));
			return id;
		};
		const ensureSeries = (name: string): number => {
			const existing = seriesIds.get(name);
			if (existing !== undefined) return existing;
			const id = seriesIds.size + 1;
			seriesIds.set(name, id);
			insertSeries.run(id, name, titleSort(name));
			return id;
		};
		const ensureTag = (name: string): number => {
			const existing = tagIds.get(name);
			if (existing !== undefined) return existing;
			const id = tagIds.size + 1;
			tagIds.set(name, id);
			insertTag.run(id, name);
			return id;
		};
		const ensurePublisher = (name: string): number => {
			const existing = publisherIds.get(name);
			if (existing !== undefined) return existing;
			const id = publisherIds.size + 1;
			publisherIds.set(name, id);
			insertPublisher.run(id, name, name);
			return id;
		};
		const ensureLanguage = (code: string): number => {
			const existing = languageIds.get(code);
			if (existing !== undefined) return existing;
			const id = languageIds.size + 1;
			languageIds.set(code, id);
			insertLanguage.run(id, code);
			return id;
		};

		const curatedSlice: readonly CuratedBook[] = CURATED_BOOKS.slice(
			0,
			spec.books,
		);
		let firstBook = { title: "", author: "", isbn: "" };
		let filesWritten = 0;
		let cachedBooksUsed = 0;

		const populate = db.transaction(() => {
			// Seed standard tags, publishers, and languages first.
			for (const tag of TAGS) ensureTag(tag);
			for (const pub of PUBLISHERS) ensurePublisher(pub);
			for (const lang of LANGUAGES) ensureLanguage(lang);

			// 1. Insert curated public-domain classics, Unicode/Cyrillic/CJK & edge cases.
			for (let idx = 0; idx < curatedSlice.length; idx++) {
				const book = curatedSlice[idx] as CuratedBook;
				const bookId = idx + 1;
				const primaryAuthor = book.authors[0] ?? "Unknown";
				const daysAgo = idx * 4;
				const addedMs = ANCHOR_MS - daysAgo * 86_400_000;
				const pubDate = `${String(Math.max(1000, book.pubYear)).padStart(4, "0")}-06-15 00:00:00+00:00`;
				const timestamp = formatTimestamp(addedMs);

				const authorFolder = sanitizePathComponent(primaryAuthor);
				const bookFolder = `${sanitizePathComponent(book.title)} (${bookId})`;
				const relPath = `${authorFolder}/${bookFolder}`;
				const writeFiles = bookId <= spec.filesLimit;
				const wantCover = book.hasCover !== false && writeFiles;
				const isbn = book.isbn ?? syntheticIsbn13(bookId);

				if (bookId === 1) {
					firstBook = { title: book.title, author: primaryAuthor, isbn };
				}

				insertBook.run(
					bookId,
					book.title,
					titleSort(book.title),
					timestamp,
					pubDate,
					book.series?.index ?? 1.0,
					authorSortName(primaryAuthor),
					relPath,
					deterministicUuid(rng),
					wantCover ? 1 : 0,
					timestamp,
				);

				for (const authorName of book.authors) {
					insertBookAuthor.run(bookId, ensureAuthor(authorName));
				}
				if (book.series) {
					insertBookSeries.run(bookId, ensureSeries(book.series.name));
				}
				for (const tag of book.tags) {
					insertBookTag.run(bookId, ensureTag(tag));
				}
				if (book.publisher) {
					insertBookPublisher.run(bookId, ensurePublisher(book.publisher));
				}
				insertBookLang.run(bookId, ensureLanguage(book.language));
				if (book.description) {
					insertComment.run(bookId, book.description);
				}
				insertIdentifier.run(bookId, "isbn", isbn);
				if (bookId === 2) {
					insertIdentifier.run(bookId, "hardcover", "the-sign-of-the-four");
				}
				if (bookId === 3) {
					insertIdentifier.run(bookId, "asin", "B00FIXTUR1");
				}
				if (book.isRead) {
					insertRead.run(bookId);
				}

				const formats = book.formats ?? ["EPUB"];
				if (writeFiles) {
					const absBookDir = path.join(outputDir, authorFolder, bookFolder);
					mkdirSync(absBookDir, { recursive: true });
					const cached = useCache
						? readCachedBookAssets(book.gutenbergId, cacheDir)
						: {};
					if (cached.epub || cached.cover) cachedBooksUsed++;

					let coverBytes: Buffer | undefined;
					if (wantCover) {
						coverBytes =
							cached.cover ??
							buildCoverPng(idx, {
								title: book.title,
								author: primaryAuthor,
								series: book.series
									? `${book.series.name} #${book.series.index}`
									: undefined,
							});
						writeFileSync(path.join(absBookDir, "cover.jpg"), coverBytes);
					}

					for (const format of formats) {
						if (format === "PDF") {
							const pdf = buildPdf({
								title: book.title,
								author: primaryAuthor,
							});
							writeFileSync(path.join(absBookDir, "book.pdf"), pdf);
							insertData.run(bookId, "PDF", pdf.length);
						} else {
							const epub =
								cached.epub ??
								buildEpub({
									title: book.title,
									author: primaryAuthor,
									isbn,
									description: book.description ?? undefined,
									language: book.language === "eng" ? "en" : book.language,
									coverPng: coverBytes,
								});
							writeFileSync(path.join(absBookDir, "book.epub"), epub);
							insertData.run(bookId, "EPUB", epub.length);
						}
					}
					filesWritten++;
				} else {
					for (const format of formats) {
						insertData.run(bookId, format, 4096);
					}
				}
			}

			// 2. Fill remaining books with deterministic generated entries.
			const remaining = spec.books - curatedSlice.length;
			if (remaining > 0) {
				const existingAuthorNames = new Set(authorIds.keys());
				const neededAuthors = Math.max(
					8,
					spec.authors - existingAuthorNames.size,
				);
				const synthAuthors = buildSyntheticAuthors(
					neededAuthors,
					existingAuthorNames,
					rng,
				);
				const synthAuthorIds = synthAuthors.map((name) => ensureAuthor(name));

				const existingSeriesNames = new Set(seriesIds.keys());
				const neededSeries = Math.max(
					4,
					spec.series - existingSeriesNames.size,
				);
				const synthSeries = buildSyntheticSeries(
					neededSeries,
					existingSeriesNames,
					rng,
				);
				const synthSeriesIds = synthSeries.map((name) => ensureSeries(name));
				const seriesCounters = new Array<number>(synthSeries.length).fill(0);

				const tagPool = TAGS.map((t) => ensureTag(t));
				const publisherPool = PUBLISHERS.map((p) => ensurePublisher(p));
				const langPool = LANGUAGES.map((l) => ensureLanguage(l));

				for (let i = 0; i < remaining; i++) {
					const bookId = curatedSlice.length + i + 1;
					const title = buildTitle(i, rng);
					const primaryIdx = Math.floor(rng() * synthAuthors.length);
					const primaryAuthor = synthAuthors[primaryIdx] as string;
					const primaryAuthorId = synthAuthorIds[primaryIdx] as number;
					const hasSecondAuthor = synthAuthors.length > 1 && rng() < 0.12;
					const secondAuthorId = hasSecondAuthor
						? (synthAuthorIds[
								(primaryIdx +
									1 +
									Math.floor(rng() * (synthAuthors.length - 1))) %
									synthAuthors.length
							] as number)
						: -1;

					const inSeries = synthSeries.length > 0 && rng() < 0.4;
					const seriesIdx = inSeries
						? Math.floor(rng() * synthSeries.length)
						: -1;
					const seriesNumber =
						seriesIdx >= 0 ? (seriesCounters[seriesIdx] ?? 0) + 1 : 1.0;
					if (seriesIdx >= 0) seriesCounters[seriesIdx] = seriesNumber;

					const daysAgo =
						curatedSlice.length * 4 + Math.floor(rng() * TIMESPAN_DAYS);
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

					insertBookAuthor.run(bookId, primaryAuthorId);
					if (secondAuthorId >= 0) {
						insertBookAuthor.run(bookId, secondAuthorId);
					}
					if (seriesIdx >= 0) {
						insertBookSeries.run(bookId, synthSeriesIds[seriesIdx] as number);
					}

					const tagCount = 1 + Math.floor(rng() * 3);
					const usedTags = new Set<number>();
					for (let t = 0; t < tagCount; t++) {
						const tagId = pick(tagPool, rng);
						if (!usedTags.has(tagId)) {
							usedTags.add(tagId);
							insertBookTag.run(bookId, tagId);
						}
					}

					insertBookPublisher.run(bookId, pick(publisherPool, rng));
					insertBookLang.run(bookId, pick(langPool, rng));
					insertComment.run(bookId, description);
					insertIdentifier.run(bookId, "isbn", isbn);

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
									? `${synthSeries[seriesIdx]} #${seriesNumber}`
									: undefined,
						});
						const epub = buildEpub({
							title,
							author: primaryAuthor,
							isbn,
							description,
							coverPng,
						});
						writeFileSync(path.join(absBookDir, "book.epub"), epub);
						writeFileSync(path.join(absBookDir, "cover.jpg"), coverPng);
						insertData.run(bookId, "EPUB", epub.length);
						filesWritten++;
					} else {
						insertData.run(bookId, "EPUB", 4096);
					}
				}
			}
		});

		populate();
		db.run("PRAGMA journal_mode = DELETE;");
		return {
			outputDir,
			schemaVersion: SCHEMA_VERSION,
			books: spec.books,
			curatedBooks: curatedSlice.length,
			cachedBooksUsed,
			authors: authorIds.size,
			series: seriesIds.size,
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
	let useCache = true;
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
		} else if (arg === "--no-cache") {
			useCache = false;
		} else if (arg === "--reset") {
			reset = true;
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				"Usage: bun run fixtures:library [-- --size small|large|xl] [--books N] [--seed N] [--output <dir>] [--all-files] [--no-cache] [--reset]",
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown option: ${arg}`);
		}
	}
	return { size, books, seed, output, allFiles, useCache, reset };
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
		useCache: parsed.useCache,
		reset: parsed.reset,
	});
	const elapsed = Math.round(performance.now() - started);
	const cachedNote =
		summary.cachedBooksUsed > 0
			? `, ${summary.cachedBooksUsed} from public-domain cache`
			: "";
	console.log(
		`[fixtures] generated v${summary.schemaVersion} library at ${summary.outputDir} (${summary.books} books, ${summary.authors} authors, ${summary.series} series, ${summary.filesWritten} with files${cachedNote}) in ${elapsed}ms`,
	);
}
