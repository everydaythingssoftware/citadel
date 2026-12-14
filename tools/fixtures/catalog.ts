export interface CuratedBook {
	title: string;
	authors: readonly string[];
	series?: { name: string; index: number };
	tags: readonly string[];
	publisher: string | null;
	language: string;
	pubYear: number;
	description: string | null;
	isbn?: string;
	isRead?: boolean;
	hasCover?: boolean;
	formats?: readonly ("EPUB" | "PDF")[];
	/** Project Gutenberg ebook ID for optional `bun run fixtures:fetch` caching. */
	gutenbergId?: number;
}

/**
 * Curated public-domain classics, multilingual/Unicode entries (diacritics,
 * Cyrillic, CJK), and deliberate UI edge cases (no cover, PDF-only,
 * multi-format, 4 co-authors, long title, missing optional fields).
 *
 * Prepended to every generated library so `small`, `large`, and `xl` all
 * include recognizable books and exercise Citadel's sorting, search, filtering,
 * and rendering edge cases out of the box.
 */
export const CURATED_BOOKS: readonly CuratedBook[] = [
	// --- Series: Sherlock Holmes ---
	{
		title: "A Study in Scarlet",
		authors: ["Arthur Conan Doyle"],
		series: { name: "Sherlock Holmes", index: 1 },
		tags: ["Mystery", "Classics"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1887,
		description:
			"Dr. John Watson returns from Afghanistan and takes lodgings at 221B Baker Street with an eccentric consulting detective.",
		isRead: true,
		gutenbergId: 244,
	},
	{
		title: "The Sign of the Four",
		authors: ["Arthur Conan Doyle"],
		series: { name: "Sherlock Holmes", index: 2 },
		tags: ["Mystery", "Classics"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1890,
		description:
			"Mary Morstan arrives at Baker Street with six lustrous pearls and a mysterious letter summoning her to the Lyceum Theatre.",
		isRead: true,
		gutenbergId: 2097,
	},
	{
		title: "The Adventures of Sherlock Holmes",
		authors: ["Arthur Conan Doyle"],
		series: { name: "Sherlock Holmes", index: 3 },
		tags: ["Mystery", "Short Stories", "Classics"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1892,
		description:
			"Twelve classic investigations, from A Scandal in Bohemia to The Adventure of the Copper Beeches.",
		gutenbergId: 1661,
	},
	{
		title: "The Hound of the Baskervilles",
		authors: ["Arthur Conan Doyle"],
		series: { name: "Sherlock Holmes", index: 4 },
		tags: ["Mystery", "Classics", "Noir"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1902,
		description:
			"A spectral hound is said to haunt the Devonshire moors and the heirs of Baskerville Hall.",
		isRead: true,
		gutenbergId: 2852,
	},

	// --- Series: Oz ---
	{
		title: "The Wonderful Wizard of Oz",
		authors: ["L. Frank Baum"],
		series: { name: "Oz", index: 1 },
		tags: ["Fantasy", "Classics"],
		publisher: "Vintage",
		language: "eng",
		pubYear: 1900,
		description:
			"A Kansas cyclone carries Dorothy and Toto to the Land of Oz, where the yellow brick road leads to the Emerald City.",
		isRead: true,
		gutenbergId: 55,
	},
	{
		title: "The Marvelous Land of Oz",
		authors: ["L. Frank Baum"],
		series: { name: "Oz", index: 2 },
		tags: ["Fantasy", "Classics"],
		publisher: "Vintage",
		language: "eng",
		pubYear: 1904,
		description:
			"Young Tip escapes from Mombi with Jack Pumpkinhead and journeys across Oz to meet the Scarecrow and Tin Woodman.",
		gutenbergId: 54,
	},

	// --- Series: Anne of Green Gables ---
	{
		title: "Anne of Green Gables",
		authors: ["L. M. Montgomery"],
		series: { name: "Anne of Green Gables", index: 1 },
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1908,
		description:
			"An imaginative, talkative orphan is mistakenly sent to Prince Edward Island to help Matthew and Marilla Cuthbert on their farm.",
		isRead: true,
		gutenbergId: 45,
	},
	{
		title: "Anne of Avonlea",
		authors: ["L. M. Montgomery"],
		series: { name: "Anne of Green Gables", index: 2 },
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1909,
		description:
			"Now sixteen, Anne Shirley begins teaching at Avonlea school while forming the Village Improvement Society.",
		gutenbergId: 47,
	},

	// --- Series: Barsoom ---
	{
		title: "A Princess of Mars",
		authors: ["Edgar Rice Burroughs"],
		series: { name: "Barsoom", index: 1 },
		tags: ["Science Fiction", "Space Opera", "Classics"],
		publisher: "Gollancz",
		language: "eng",
		pubYear: 1917,
		description:
			"John Carter is transported to a dying Mars populated by four-armed Tharks and warring city-states.",
		gutenbergId: 62,
	},
	{
		title: "The Gods of Mars",
		authors: ["Edgar Rice Burroughs"],
		series: { name: "Barsoom", index: 2 },
		tags: ["Science Fiction", "Space Opera"],
		publisher: "Gollancz",
		language: "eng",
		pubYear: 1918,
		description:
			"Returning to Barsoom after ten years on Earth, John Carter lands in the forbidden Valley Dor.",
		gutenbergId: 64,
	},

	// --- Standalone English Classics ---
	{
		title: "Pride and Prejudice",
		authors: ["Jane Austen"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1813,
		description:
			"Elizabeth Bennet navigates family expectations, first impressions, and the proud Mr. Darcy in Regency Hertfordshire.",
		isRead: true,
		gutenbergId: 1342,
	},
	{
		title: "Frankenstein",
		authors: ["Mary Shelley"],
		tags: ["Science Fiction", "Classics", "Speculative"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1818,
		description:
			"Victor Frankenstein assembles a sentient creature in his Ingolstadt laboratory and flees from what he has made.",
		isRead: true,
		gutenbergId: 84,
	},
	{
		title: "The Time Machine",
		authors: ["H. G. Wells"],
		tags: ["Science Fiction", "Classics"],
		publisher: "Gollancz",
		language: "eng",
		pubYear: 1895,
		description:
			"A Victorian inventor travels eight hundred thousand years into the future to encounter the Eloi and the Morlocks.",
		isRead: true,
		gutenbergId: 35,
	},
	{
		title: "The War of the Worlds",
		authors: ["H. G. Wells"],
		tags: ["Science Fiction", "Classics"],
		publisher: "Gollancz",
		language: "eng",
		pubYear: 1898,
		description:
			"Cylinders fall from Mars onto Horsell Common, unleashing tripod fighting-machines across southern England.",
		gutenbergId: 36,
	},
	{
		title: "Moby-Dick",
		authors: ["Herman Melville"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1851,
		description:
			"Ishmael signs aboard the whaling ship Pequod under the obsessive Captain Ahab in pursuit of the white whale.",
		gutenbergId: 2701,
	},
	{
		title: "The Count of Monte Cristo",
		authors: ["Alexandre Dumas"],
		tags: ["Classics", "Historical Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1844,
		description:
			"Wrongfully imprisoned in the Château d'If, Edmond Dantès escapes to claim a hidden fortune and settle old debts.",
		isRead: true,
		gutenbergId: 1184,
	},
	{
		title: "Meditations",
		authors: ["Marcus Aurelius"],
		tags: ["Philosophy", "Classics", "Essays"],
		publisher: "Modern Library",
		language: "eng",
		pubYear: 180,
		description:
			"Private stoic reflections written by the Roman emperor while on military campaign along the Danube.",
		isRead: true,
		gutenbergId: 2680,
	},
	{
		title: "Dracula",
		authors: ["Bram Stoker"],
		tags: ["Classics", "Speculative"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1897,
		description:
			"Solicitor Jonathan Harker travels to Transylvania to close a London real-estate deal for the enigmatic Count Dracula.",
		gutenbergId: 345,
	},
	{
		title: "Alice's Adventures in Wonderland",
		authors: ["Lewis Carroll"],
		tags: ["Fantasy", "Classics"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1865,
		description:
			"Following a hurried White Rabbit down a rabbit-hole, Alice tumbles into a world of riddles and croquet.",
		isRead: true,
		gutenbergId: 11,
	},
	{
		title: "The Picture of Dorian Gray",
		authors: ["Oscar Wilde"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1890,
		description:
			"A young Londoner stays effortlessly youthful while his hidden portrait bears every mark of time and conscience.",
		gutenbergId: 174,
	},
	{
		title: "Jane Eyre",
		authors: ["Charlotte Brontë"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1847,
		description:
			"Orphaned Jane Eyre becomes governess at Thornfield Hall and uncovers the secret kept in its upper rooms.",
		gutenbergId: 1260,
	},
	{
		title: "Wuthering Heights",
		authors: ["Emily Brontë"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1847,
		description:
			"A tempestuous chronicle of the Earnshaw and Linton families across the Yorkshire moors.",
		gutenbergId: 768,
	},
	{
		title: "The Metamorphosis",
		authors: ["Franz Kafka"],
		tags: ["Classics", "Speculative", "Short Stories"],
		publisher: "New Directions",
		language: "eng",
		pubYear: 1915,
		description:
			"Gregor Samsa wakes one morning from uneasy dreams to find himself transformed into a monstrous vermin.",
		isRead: true,
		gutenbergId: 5200,
	},
	{
		title: "Walden",
		authors: ["Henry David Thoreau"],
		tags: ["Essays", "Nature", "Philosophy"],
		publisher: "Vintage",
		language: "eng",
		pubYear: 1854,
		description:
			"Two years, two months, and two days living simply in a hand-built cabin beside Walden Pond.",
		gutenbergId: 205,
	},
	{
		title: "Flatland: A Romance of Many Dimensions",
		authors: ["Edwin A. Abbott"],
		tags: ["Mathematics", "Science Fiction", "Classics"],
		publisher: "MIT Press",
		language: "eng",
		pubYear: 1884,
		description:
			"A Square from a two-dimensional world is visited by a Sphere who reveals the third dimension.",
		gutenbergId: 201,
	},

	// --- Unicode & Diacritics (French, Spanish, German, Danish, Polish) ---
	{
		title: "Les Misérables",
		authors: ["Victor Hugo"],
		tags: ["Classics", "Historical Fiction"],
		publisher: "Gallimard",
		language: "fra",
		pubYear: 1862,
		description:
			"Jean Valjean cherche la rédemption dans la France du XIXe siècle, poursuivi par l'inspecteur Javert.",
		gutenbergId: 17489,
	},
	{
		title: "Du côté de chez Swann",
		authors: ["Marcel Proust"],
		series: { name: "À la recherche du temps perdu", index: 1 },
		tags: ["Classics", "Literary Fiction"],
		publisher: "Gallimard",
		language: "fra",
		pubYear: 1913,
		description:
			"Une madeleine trempée dans le thé fait ressurgir les souvenirs d'enfance à Combray.",
		gutenbergId: 2650,
	},
	{
		title: "Germinal",
		authors: ["Émile Zola"],
		tags: ["Classics", "Historical Fiction"],
		publisher: "Gallimard",
		language: "fra",
		pubYear: 1885,
		description:
			"Étienne Lantier arrive dans les mines de charbon du Nord où couve une grève décisive.",
		gutenbergId: 5711,
	},
	{
		title: "Don Quijote de la Mancha",
		authors: ["Miguel de Cervantes Saavedra"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "spa",
		pubYear: 1605,
		description:
			"En un lugar de la Mancha, un hidalgo se lanza a los caminos acompañado de Sancho Panza.",
		gutenbergId: 2000,
	},
	{
		title: "Also sprach Zarathustra",
		authors: ["Friedrich Nietzsche"],
		tags: ["Philosophy", "Classics"],
		publisher: "Pushkin Press",
		language: "deu",
		pubYear: 1883,
		description:
			"Ein Buch für Alle und Keinen: Reden über Werte, Schöpfung und ewige Wiederkehr.",
		gutenbergId: 7205,
	},
	{
		title: "Frygt og Bæven",
		authors: ["Søren Kierkegaard"],
		tags: ["Philosophy", "Essays"],
		publisher: "Pushkin Press",
		language: "dan",
		pubYear: 1843,
		description:
			"En dialektisk lyrik om troens paradoks og den enkeltes ansvar.",
	},

	// --- Cyrillic (Russian & Ukrainian) ---
	{
		title: "Война и мир",
		authors: ["Лев Николаевич Толстой"],
		tags: ["Classics", "Historical Fiction"],
		publisher: "Pushkin Press",
		language: "rus",
		pubYear: 1869,
		description:
			"Эпопея о судьбах семей Болконских, Ростовых и Безуховых на фоне наполеоновских войн.",
		isRead: true,
	},
	{
		title: "Преступление и наказание",
		authors: ["Фёдор Михайлович Достоевский"],
		tags: ["Classics", "Literary Fiction", "Philosophy"],
		publisher: "Pushkin Press",
		language: "rus",
		pubYear: 1866,
		description:
			"История бывшего студента Родиона Раскольникова в летнем Петербурге.",
	},
	{
		title: "Вишнёвый сад",
		authors: ["Антон Павлович Чехов"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Pushkin Press",
		language: "rus",
		pubYear: 1904,
		description:
			"Комедия в четырёх действиях о прощании с родовым имением и переменах времени.",
	},
	{
		title: "Кобзар",
		authors: ["Тарас Шевченко"],
		tags: ["Poetry", "Classics"],
		publisher: "Pushkin Press",
		language: "ukr",
		pubYear: 1840,
		description: "Збірка поетичних творів про волю, пам'ять і долю України.",
	},

	// --- CJK (Japanese, Chinese, Korean) ---
	{
		title: "吾輩は猫である",
		authors: ["夏目 漱石"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "New Directions",
		language: "jpn",
		pubYear: 1905,
		description:
			"名前のない一匹の猫の目を通して明治時代の知識人たちをユーモラスに描く長編小説。",
		isRead: true,
	},
	{
		title: "羅生門",
		authors: ["芥川 龍之介"],
		tags: ["Short Stories", "Classics"],
		publisher: "New Directions",
		language: "jpn",
		pubYear: 1915,
		description:
			"荒廃した平安京の羅生門の下で、ある下人が生きるための選択を迫られる短編。",
	},
	{
		title: "三國演義",
		authors: ["羅貫中"],
		tags: ["Classics", "Historical Fiction"],
		publisher: "Penguin Classics",
		language: "zho",
		pubYear: 1522,
		description: "東漢末年至西晉初年魏、蜀、吳三國群雄逐鹿的長篇歷史小說。",
	},
	{
		title: "紅樓夢",
		authors: ["曹雪芹"],
		tags: ["Classics", "Literary Fiction"],
		publisher: "Penguin Classics",
		language: "zho",
		pubYear: 1791,
		description: "以賈、史、王、薛四大家族興衰為背景的古典長篇小說。",
	},
	{
		title: "춘향전",
		authors: ["작자 미상"],
		tags: ["Classics", "Folklore"],
		publisher: "Penguin Classics",
		language: "kor",
		pubYear: 1800,
		description: "남원의 성춘향과 이몽룡의 사랑과 절개를 그린 한국 고전 소설.",
	},

	// --- Deliberate UI Edge Cases ---
	{
		// Edge case: no cover (tests placeholder cover art)
		title: "The Art of War",
		authors: ["Sun Tzu"],
		tags: ["Philosophy", "History"],
		publisher: "Vintage",
		language: "eng",
		pubYear: 1910,
		description:
			"Thirteen concise chapters on strategy, terrain, and preparation. Intentionally has no cover image.",
		hasCover: false,
		gutenbergId: 132,
	},
	{
		// Edge case: PDF-only format
		title: "A Mathematical Theory of Communication",
		authors: ["Claude E. Shannon"],
		tags: ["Mathematics", "Technology", "Essays"],
		publisher: "MIT Press",
		language: "eng",
		pubYear: 1948,
		description:
			"Foundational paper introducing information entropy and channel capacity. Stored as PDF-only.",
		formats: ["PDF"],
	},
	{
		// Edge case: multi-format (both EPUB and PDF on one book)
		title: "The Republic",
		authors: ["Plato"],
		tags: ["Philosophy", "Classics"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1871,
		description:
			"Socratic dialogues concerning justice, the order of the city-state, and the allegory of the cave. Includes both EPUB and PDF.",
		formats: ["EPUB", "PDF"],
		gutenbergId: 1497,
	},
	{
		// Edge case: 3+ co-authors (tests author wrapping & truncation)
		title: "The Federalist Papers",
		authors: [
			"Alexander Hamilton",
			"James Madison",
			"John Jay",
			"Publius (Collective)",
		],
		tags: ["History", "Essays", "Economics"],
		publisher: "Vintage",
		language: "eng",
		pubYear: 1788,
		description:
			"Eighty-five essays on constitutional structure, separation of powers, and federal governance.",
		gutenbergId: 1404,
	},
	{
		// Edge case: very long title (tests line clamping & layout)
		title:
			"The Complete and Unabridged Chronicle of the Remarkable Voyages, Observations, and Curious Discoveries of Captain Lemuel Gulliver Across Four Remote Nations of the World",
		authors: ["Jonathan Swift"],
		tags: ["Classics", "Speculative"],
		publisher: "Penguin Classics",
		language: "eng",
		pubYear: 1726,
		description:
			"Satirical voyages to Lilliput, Brobdingnag, Laputa, and the land of the Houyhnhnms. Intentionally long title for layout testing.",
		gutenbergId: 829,
	},
	{
		// Edge case: missing optional metadata (no tags, no publisher, no description)
		title: "Unfiled Manuscript Fragment",
		authors: ["Unknown"],
		tags: [],
		publisher: null,
		language: "eng",
		pubYear: 1924,
		description: null,
	},
];
