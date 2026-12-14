// Downloads real public-domain EPUBs and covers from Project Gutenberg into a
// machine-local cache (`~/.cache/citadel-fixtures/gutenberg/`) so subsequent
// `fixtures:library` and worktree runs get real books and cover art in ~100ms.
//
// Usage:
//   bun run fixtures:fetch [-- --limit N] [--force]
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { cachedCoverPath, cachedEpubPath, fixtureCacheDir } from "./cache";
import { CURATED_BOOKS } from "./catalog";

const epubUrl = (id: number) =>
	`https://www.gutenberg.org/ebooks/${id}.epub3.images`;
const coverUrl = (id: number) =>
	`https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`;

const downloadToFile = async (
	url: string,
	target: string,
	force: boolean,
): Promise<"cached" | "downloaded" | "skipped"> => {
	if (!force && existsSync(target)) return "cached";
	const response = await fetch(url, {
		redirect: "follow",
		headers: { "User-Agent": "Citadel-Dev-Fixtures/1.0" },
	});
	if (!response.ok) return "skipped";
	const bytes = Buffer.from(await response.arrayBuffer());
	if (bytes.length < 512) return "skipped";
	writeFileSync(target, bytes);
	return "downloaded";
};

const parseArgs = (argv: string[]) => {
	let limit = Number.POSITIVE_INFINITY;
	let force = false;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--limit" && argv[i + 1]) {
			limit = Number(argv[++i]);
			if (!Number.isInteger(limit) || limit < 1) {
				throw new Error("--limit must be a positive integer");
			}
		} else if (argv[i] === "--force") {
			force = true;
		} else if (argv[i] === "--help" || argv[i] === "-h") {
			console.log("Usage: bun run fixtures:fetch [-- --limit N] [--force]");
			process.exit(0);
		} else {
			throw new Error(`Unknown option: ${argv[i]}`);
		}
	}
	return { limit, force };
};

if (import.meta.main) {
	const { limit, force } = parseArgs(process.argv.slice(2));
	const cacheDir = fixtureCacheDir();
	mkdirSync(cacheDir, { recursive: true });

	const targets = CURATED_BOOKS.filter(
		(book): book is typeof book & { gutenbergId: number } =>
			book.gutenbergId !== undefined,
	).slice(0, limit);

	let downloaded = 0;
	let cached = 0;
	let failed = 0;

	console.log(
		`[fixtures] caching up to ${targets.length} public-domain books into ${cacheDir}...`,
	);
	for (const book of targets) {
		try {
			const epubStatus = await downloadToFile(
				epubUrl(book.gutenbergId),
				cachedEpubPath(book.gutenbergId, cacheDir),
				force,
			);
			if (book.hasCover !== false) {
				await downloadToFile(
					coverUrl(book.gutenbergId),
					cachedCoverPath(book.gutenbergId, cacheDir),
					force,
				);
			}
			if (epubStatus === "downloaded") {
				downloaded++;
				console.log(`  downloaded #${book.gutenbergId} ${book.title}`);
			} else if (epubStatus === "cached") {
				cached++;
			} else {
				failed++;
			}
		} catch {
			failed++;
		}
	}

	console.log(
		`[fixtures] done (${downloaded} downloaded, ${cached} already cached, ${failed} skipped). Run \`bun run fixtures:library -- --reset\` to use them.`,
	);
}
