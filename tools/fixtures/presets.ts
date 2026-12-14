export const FIXTURE_SIZES = {
	small: { books: 80, authors: 28, series: 10, filesLimit: 80 },
	large: { books: 5_000, authors: 500, series: 120, filesLimit: 100 },
	xl: { books: 55_000, authors: 3_000, series: 800, filesLimit: 100 },
} as const;

export type FixtureSize = keyof typeof FIXTURE_SIZES;

export interface FixtureSpec {
	books: number;
	authors: number;
	series: number;
	filesLimit: number;
	seed: number;
}

export const DEFAULT_FIXTURE_SIZE: FixtureSize = "small";
export const DEFAULT_FIXTURE_SEED = 42;

export const isFixtureSize = (value: string): value is FixtureSize =>
	value in FIXTURE_SIZES;

export const resolveFixtureSpec = (options: {
	size?: FixtureSize;
	books?: number;
	seed?: number;
	allFiles?: boolean;
}): FixtureSpec => {
	const preset = FIXTURE_SIZES[options.size ?? DEFAULT_FIXTURE_SIZE];
	const books = options.books ?? preset.books;
	const authors =
		options.books === undefined
			? preset.authors
			: Math.max(5, Math.min(books, Math.round(books * 0.25)));
	const series =
		options.books === undefined
			? preset.series
			: Math.max(2, Math.min(Math.floor(books / 3), Math.round(books * 0.1)));
	const filesLimit = options.allFiles
		? books
		: Math.min(books, preset.filesLimit);
	return {
		books,
		authors,
		series,
		filesLimit,
		seed: options.seed ?? DEFAULT_FIXTURE_SEED,
	};
};

/** Deterministic Mulberry32 PRNG. */
export const createRng = (seed: number): (() => number) => {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

export const titleSort = (title: string): string => {
	const match = /^(A|An|The)\s+(.*)$/i.exec(title);
	return match ? `${match[2]}, ${match[1]}` : title;
};

export const authorSortName = (name: string): string => {
	const parts = name.trim().split(/\s+/);
	if (parts.length < 2) return name;
	const last = parts[parts.length - 1];
	const rest = parts.slice(0, -1).join(" ");
	return `${last}, ${rest}`;
};

export const sanitizePathComponent = (value: string): string =>
	value
		.replace(/[\\/:*?"<>|]/g, "_")
		.trim()
		.slice(0, 62) || "Unknown";

export const deterministicUuid = (rng: () => number): string => {
	const hex = (count: number) =>
		Array.from({ length: count }, () =>
			Math.floor(rng() * 16).toString(16),
		).join("");
	const variant = (8 + Math.floor(rng() * 4)).toString(16);
	return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
};

/** Computes a valid ISBN-13 with check digit from a 9-digit book index. */
export const syntheticIsbn13 = (bookNumber: number): string => {
	const prefix = "9780";
	const body = String(10000000 + (bookNumber % 89999999)).padStart(8, "0");
	const digits = `${prefix}${body}`;
	let sum = 0;
	for (let i = 0; i < 12; i++) {
		sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
	}
	const check = (10 - (sum % 10)) % 10;
	return `${digits}${check}`;
};

export const FIRST_NAMES = [
	"Alice",
	"Marcus",
	"Elena",
	"Viktor",
	"Priya",
	"Hana",
	"Diego",
	"Sofia",
	"Liam",
	"Aisha",
	"Tomas",
	"Ingrid",
	"Kofi",
	"Mei",
	"Rafael",
	"Noor",
	"Bram",
	"Celeste",
	"Owen",
	"Yuki",
	"Farid",
	"Greta",
	"Nikolai",
	"Amara",
	"Luca",
	"Sana",
	"Clara",
	"Jonas",
	"Zara",
	"Emile",
	"Rosa",
	"Dmitri",
	"Leila",
	"Hugo",
	"Anya",
	"Felix",
	"Carmen",
	"Ivan",
	"Tessa",
	"Marco",
	"Nia",
	"Oscar",
	"Paloma",
	"Quentin",
	"Ruth",
	"Sven",
	"Talia",
	"Umar",
	"Vera",
	"Wren",
	"Ximena",
	"Yusuf",
	"Zoe",
	"Arthur",
	"Bea",
	"Callum",
	"Delia",
	"Ezra",
	"Fiona",
	"Gideon",
	"Helena",
	"Idris",
	"June",
	"Kai",
] as const;

export const LAST_NAMES = [
	"Ashcroft",
	"Blackwood",
	"Castellanos",
	"Duval",
	"Everhart",
	"Fontaine",
	"Galloway",
	"Hargrove",
	"Ishikawa",
	"Jansen",
	"Kowalski",
	"Lindqvist",
	"Marchetti",
	"Nakamura",
	"Okafor",
	"Petrov",
	"Quintana",
	"Reyes",
	"Sinclair",
	"Thorne",
	"Underwood",
	"Vasquez",
	"Whitfield",
	"Xiao",
	"Yamamoto",
	"Zabala",
	"Abernathy",
	"Bellweather",
	"Calloway",
	"Dunmore",
	"Eastwood",
	"Fairchild",
	"Grayson",
	"Holloway",
	"Ingram",
	"Jessup",
	"Kensington",
	"Larkspur",
	"Moreau",
	"Nightingale",
	"Orsini",
	"Pemberton",
	"Quill",
	"Ravensworth",
	"Sterling",
	"Townsend",
	"Upshaw",
	"Vance",
	"Winslow",
	"Xanthos",
	"Youngblood",
	"Zeller",
	"Mercer",
	"Carrow",
	"Fleming",
	"Grafton",
	"Halloran",
	"Ivers",
	"Jarvis",
	"Kirkwood",
	"Lockhart",
	"Maddox",
	"Norwood",
	"Ostrander",
] as const;

export const ADJECTIVES = [
	"Crimson",
	"Silent",
	"Broken",
	"Golden",
	"Hidden",
	"Shattered",
	"Distant",
	"Midnight",
	"Velvet",
	"Iron",
	"Winter",
	"Scarlet",
	"Hollow",
	"Forgotten",
	"Wandering",
	"Electric",
	"Salted",
	"Paper",
	"Amber",
	"Glass",
	"Ashen",
	"Copper",
	"Silver",
	"Quiet",
	"Pale",
	"Obsidian",
	"Northern",
	"Sunken",
	"Bright",
	"Bitter",
	"Gilded",
	"Solitary",
] as const;

export const NOUNS = [
	"Harbor",
	"Cartographer",
	"Compass",
	"Orchard",
	"Archive",
	"Lighthouse",
	"Meridian",
	"Citadel",
	"Clockwork",
	"Almanac",
	"Labyrinth",
	"Voyage",
	"Observatory",
	"Lantern",
	"Chronicle",
	"Shoreline",
	"Bridge",
	"Garden",
	"Telescope",
	"Tapestry",
	"Archipelago",
	"Cathedral",
	"Pendulum",
	"Canyon",
	"Ledger",
	"Ferryman",
	"Glacier",
	"Atlas",
	"Monastery",
	"Station",
	"Solstice",
	"Engine",
] as const;

export const SERIES_SUFFIXES = [
	"Chronicles",
	"Cycle",
	"Trilogy",
	"Quartet",
	"Files",
	"Diaries",
	"Saga",
	"Books",
] as const;

export const TAGS = [
	"Science Fiction",
	"Fantasy",
	"Mystery",
	"Historical Fiction",
	"Biography",
	"History",
	"Essays",
	"Philosophy",
	"Classics",
	"Short Stories",
	"Technology",
	"Nature",
	"Architecture",
	"Travel",
	"Poetry",
	"Speculative",
	"Noir",
	"Literary Fiction",
	"Space Opera",
	"Cyberpunk",
	"Folklore",
	"Mathematics",
	"Economics",
	"Design",
] as const;

export const PUBLISHERS = [
	"Gollancz",
	"Tor Books",
	"Penguin Classics",
	"Faber & Faber",
	"Orbit",
	"Vintage",
	"Subterranean Press",
	"DAW Books",
	"New Directions",
	"Farrar, Straus and Giroux",
	"MIT Press",
	"Fitzcarraldo Editions",
	"Verso",
	"Pushkin Press",
	"Graywolf Press",
	"Bantam Spectra",
] as const;

export const LANGUAGES = [
	"eng",
	"eng",
	"eng",
	"eng",
	"eng",
	"eng",
	"fra",
	"spa",
	"deu",
	"jpn",
] as const;

export interface LooseBookFixture {
	filename: string;
	format: "epub" | "pdf";
	title: string;
	author: string;
	isbn: string;
	description: string;
	paletteIndex: number;
}

/**
 * Deterministic loose books for testing Add Book / upload / drag-and-drop.
 * The caller can also append a duplicate of book #1 from the generated library.
 */
export const LOOSE_SAMPLE_BOOKS: readonly LooseBookFixture[] = [
	{
		filename: "The Cartographer's Pocket Atlas.epub",
		format: "epub",
		title: "The Cartographer's Pocket Atlas",
		author: "Elena Vance",
		isbn: syntheticIsbn13(900001),
		description: "A field guide to imaginary coastlines and tidal ink.",
		paletteIndex: 0,
	},
	{
		filename: "Notes from the Glass Observatory.epub",
		format: "epub",
		title: "Notes from the Glass Observatory",
		author: "Tomas Lindqvist",
		isbn: syntheticIsbn13(900002),
		description: "Winter observations recorded above the sixtieth parallel.",
		paletteIndex: 1,
	},
	{
		filename: "Letters to a Clockmaker.epub",
		format: "epub",
		title: "Letters to a Clockmaker",
		author: "Priya Okafor",
		isbn: syntheticIsbn13(900003),
		description: "Correspondence on escapements, brass gears, and patience.",
		paletteIndex: 2,
	},
	{
		filename: "The Salt Merchant's Ledger.epub",
		format: "epub",
		title: "The Salt Merchant's Ledger",
		author: "Rafael Castellanos",
		isbn: syntheticIsbn13(900004),
		description: "Trade routes and harbor gossip from a vanished port.",
		paletteIndex: 3,
	},
	{
		filename: "A Quiet Architecture.epub",
		format: "epub",
		title: "A Quiet Architecture",
		author: "Hana Ishikawa",
		isbn: syntheticIsbn13(900005),
		description: "Essays on daylight, timber joinery, and small rooms.",
		paletteIndex: 4,
	},
	{
		filename: "The Ferryman of Meridian Bay.epub",
		format: "epub",
		title: "The Ferryman of Meridian Bay",
		author: "Kofi Mercer",
		isbn: syntheticIsbn13(900006),
		description: "A novella set on the last crossing before autumn fog.",
		paletteIndex: 5,
	},
	{
		filename: "Catalog of Forgotten Engines.epub",
		format: "epub",
		title: "Catalog of Forgotten Engines",
		author: "Greta Kowalski",
		isbn: syntheticIsbn13(900007),
		description: "Illustrated sketches of pneumatic looms and tide mills.",
		paletteIndex: 6,
	},
	{
		filename: "The Orchard at Solstice.epub",
		format: "epub",
		title: "The Orchard at Solstice",
		author: "Sana Moreau",
		isbn: syntheticIsbn13(900008),
		description: "Four seasons tending heirloom pears on a windswept ridge.",
		paletteIndex: 7,
	},
	{
		filename: "Field Notes on Distributed Systems.pdf",
		format: "pdf",
		title: "Field Notes on Distributed Systems",
		author: "Marcus Galloway",
		isbn: syntheticIsbn13(900009),
		description: "Practical notes on clocks, consensus, and partial failure.",
		paletteIndex: 8,
	},
] as const;
