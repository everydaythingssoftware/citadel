import { existsSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

interface ZipEntry {
	name: string;
	data: Buffer;
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) {
			c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		}
		table[n] = c >>> 0;
	}
	return table;
})();

const crc32 = (data: Buffer): number => {
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i++) {
		crc = (CRC_TABLE[(crc ^ (data[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
};

/** Builds an uncompressed (STORE) ZIP buffer — valid for EPUB (`mimetype` first). */
export const buildStoredZip = (entries: readonly ZipEntry[]): Buffer => {
	const localParts: Buffer[] = [];
	const centralParts: Buffer[] = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBytes = Buffer.from(entry.name, "utf8");
		const crc = crc32(entry.data);
		const size = entry.data.length;

		const localHeader = Buffer.alloc(30);
		localHeader.writeUInt32LE(0x04034b50, 0);
		localHeader.writeUInt16LE(20, 4);
		localHeader.writeUInt16LE(0, 6);
		localHeader.writeUInt16LE(0, 8); // STORE
		localHeader.writeUInt16LE(0, 10);
		localHeader.writeUInt16LE(0x0021, 12); // 1980-01-01
		localHeader.writeUInt32LE(crc, 14);
		localHeader.writeUInt32LE(size, 18);
		localHeader.writeUInt32LE(size, 22);
		localHeader.writeUInt16LE(nameBytes.length, 26);
		localHeader.writeUInt16LE(0, 28);

		localParts.push(localHeader, nameBytes, entry.data);

		const centralHeader = Buffer.alloc(46);
		centralHeader.writeUInt32LE(0x02014b50, 0);
		centralHeader.writeUInt16LE(20, 4);
		centralHeader.writeUInt16LE(20, 6);
		centralHeader.writeUInt16LE(0, 8);
		centralHeader.writeUInt16LE(0, 10);
		centralHeader.writeUInt16LE(0, 12);
		centralHeader.writeUInt16LE(0x0021, 14);
		centralHeader.writeUInt32LE(crc, 16);
		centralHeader.writeUInt32LE(size, 20);
		centralHeader.writeUInt32LE(size, 24);
		centralHeader.writeUInt16LE(nameBytes.length, 28);
		centralHeader.writeUInt16LE(0, 30);
		centralHeader.writeUInt16LE(0, 32);
		centralHeader.writeUInt16LE(0, 34);
		centralHeader.writeUInt16LE(0, 36);
		centralHeader.writeUInt32LE(0, 38);
		centralHeader.writeUInt32LE(offset, 42);

		centralParts.push(centralHeader, nameBytes);
		offset += localHeader.length + nameBytes.length + size;
	}

	const centralDir = Buffer.concat(centralParts);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(entries.length, 8);
	eocd.writeUInt16LE(entries.length, 10);
	eocd.writeUInt32LE(centralDir.length, 12);
	eocd.writeUInt32LE(offset, 16);
	eocd.writeUInt16LE(0, 20);

	return Buffer.concat([...localParts, centralDir, eocd]);
};

const xmlEscape = (value: string): string =>
	value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

interface CoverPalette {
	bg: string;
	accent: string;
	ink: string;
	bandBg: string;
	bandInk: string;
}

const DEFAULT_PALETTE: CoverPalette = {
	bg: "#1e3a5f",
	accent: "#d8a24a",
	ink: "#f7f4ec",
	bandBg: "#f5efe2",
	bandInk: "#1a2b44",
};

const PALETTES: readonly CoverPalette[] = [
	DEFAULT_PALETTE,
	{
		bg: "#5c222e",
		accent: "#e8c290",
		ink: "#faf5ee",
		bandBg: "#f6eee4",
		bandInk: "#431822",
	},
	{
		bg: "#214b40",
		accent: "#cddcb4",
		ink: "#f5f7f0",
		bandBg: "#f2f4ea",
		bandInk: "#183830",
	},
	{
		bg: "#372c54",
		accent: "#e2b2c8",
		ink: "#f8f4f7",
		bandBg: "#f5eff4",
		bandInk: "#281f3f",
	},
	{
		bg: "#6e3b22",
		accent: "#f0d4a4",
		ink: "#fbf5eb",
		bandBg: "#f8efe2",
		bandInk: "#4e2816",
	},
	{
		bg: "#23404d",
		accent: "#a8d6dc",
		ink: "#f3f8f9",
		bandBg: "#edf4f5",
		bandInk: "#1a303a",
	},
	{
		bg: "#494f2a",
		accent: "#e6dca6",
		ink: "#f8f6ec",
		bandBg: "#f4f1e2",
		bandInk: "#34391d",
	},
	{
		bg: "#393332",
		accent: "#e48064",
		ink: "#f9f5f2",
		bandBg: "#f6efea",
		bandInk: "#2a2524",
	},
	{
		bg: "#1a4d6e",
		accent: "#f0ce4e",
		ink: "#f6f8fa",
		bandBg: "#f5f2e6",
		bandInk: "#143a54",
	},
	{
		bg: "#522848",
		accent: "#f0b896",
		ink: "#faf4f7",
		bandBg: "#f8eff3",
		bandInk: "#3b1c33",
	},
];

const wrapText = (
	text: string,
	maxChars: number,
	maxLines: number,
): string[] => {
	const words = text.trim().split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let current = "";
	for (const word of words) {
		const next = current ? `${current} ${word}` : word;
		if (next.length <= maxChars) {
			current = next;
		} else {
			if (current) lines.push(current);
			current = word.slice(0, maxChars);
			if (lines.length === maxLines) return lines;
		}
	}
	if (current && lines.length < maxLines) lines.push(current);
	return lines;
};

export interface CoverText {
	title?: string;
	author?: string;
	series?: string;
}

/** Builds a 300×450 (2:3) editorial SVG book cover with serif/sans typography. */
export const buildCoverSvg = (variant: number, text?: CoverText): string => {
	const palette =
		PALETTES[Math.abs(variant) % PALETTES.length] ?? DEFAULT_PALETTE;
	const style = Math.abs(variant) % 3;
	const title = text?.title ?? "Untitled";
	const author = text?.author ?? "";
	const series = text?.series ?? "";

	const serif =
		"Georgia, 'Songti SC', 'Songti TC', 'Noto Serif CJK SC', 'DejaVu Serif', serif";
	const sans =
		"Arial, 'Helvetica Neue', 'Hiragino Sans GB', 'Apple SD Gothic Neo', 'Noto Sans CJK SC', 'DejaVu Sans', sans-serif";

	const spine = `<rect x="0" y="0" width="14" height="450" fill="#000000" fill-opacity="0.18"/>
  <rect x="14" y="0" width="2" height="450" fill="#ffffff" fill-opacity="0.12"/>`;

	if (style === 1) {
		const titleLines = wrapText(title, 15, 4);
		const titleSize = titleLines.length >= 4 ? 26 : 30;
		const lineH = titleSize + 8;
		const titleTop = 128 - Math.floor(((titleLines.length - 1) * lineH) / 2);
		const titleSvg = titleLines
			.map(
				(line, i) =>
					`<text x="157" y="${titleTop + i * lineH}" fill="${palette.bandInk}" font-family="${serif}" font-size="${titleSize}" font-weight="600" text-anchor="middle">${xmlEscape(line)}</text>`,
			)
			.join("\n  ");
		const seriesSvg = series
			? `<text x="157" y="46" fill="${palette.bg}" font-family="${sans}" font-size="11" letter-spacing="1.5" text-anchor="middle">${xmlEscape(series.toUpperCase().slice(0, 28))}</text>`
			: "";
		const authorLines = wrapText(author, 20, 2);
		const authorSvg = authorLines
			.map(
				(line, i) =>
					`<text x="157" y="${378 + i * 22}" fill="${palette.accent}" font-family="${sans}" font-size="15" font-weight="500" letter-spacing="1.2" text-anchor="middle">${xmlEscape(line.toUpperCase())}</text>`,
			)
			.join("\n  ");

		return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="${palette.bg}"/>
  <rect x="14" y="18" width="286" height="222" fill="${palette.bandBg}"/>
  <rect x="14" y="240" width="286" height="4" fill="${palette.accent}"/>
  <circle cx="157" cy="306" r="24" fill="none" stroke="${palette.accent}" stroke-width="1.5" stroke-opacity="0.7"/>
  <circle cx="157" cy="306" r="6" fill="${palette.accent}" fill-opacity="0.85"/>
  ${seriesSvg}
  ${titleSvg}
  ${authorSvg}
  ${spine}
</svg>`;
	}

	if (style === 2) {
		const titleLines = wrapText(title, 12, 5);
		const titleSize = titleLines.length >= 4 ? 25 : 29;
		const lineH = titleSize + 8;
		const titleSvg = titleLines
			.map(
				(line, i) =>
					`<text x="38" y="${112 + i * lineH}" fill="${palette.ink}" font-family="${serif}" font-size="${titleSize}" font-weight="600">${xmlEscape(line)}</text>`,
			)
			.join("\n  ");
		const seriesSvg = series
			? `<text x="38" y="54" fill="${palette.accent}" font-family="${sans}" font-size="11" letter-spacing="1.6">${xmlEscape(series.toUpperCase().slice(0, 26))}</text>`
			: "";
		const authorLines = wrapText(author, 20, 2);
		const authorSvg = authorLines
			.map(
				(line, i) =>
					`<text x="38" y="${376 + i * 22}" fill="${palette.accent}" font-family="${sans}" font-size="15" font-weight="500" letter-spacing="1">${xmlEscape(line)}</text>`,
			)
			.join("\n  ");

		return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="${palette.bg}"/>
  <rect x="38" y="344" width="64" height="3" fill="${palette.accent}"/>
  ${seriesSvg}
  ${titleSvg}
  ${authorSvg}
  ${spine}
</svg>`;
	}

	const titleLines = wrapText(title, 14, 4);
	const titleSize = titleLines.length >= 4 ? 26 : 31;
	const lineH = titleSize + 9;
	const titleTop = 172 - Math.floor(((titleLines.length - 1) * lineH) / 2);
	const titleSvg = titleLines
		.map(
			(line, i) =>
				`<text x="157" y="${titleTop + i * lineH}" fill="${palette.ink}" font-family="${serif}" font-size="${titleSize}" font-weight="600" text-anchor="middle">${xmlEscape(line)}</text>`,
		)
		.join("\n  ");
	const seriesSvg = series
		? `<text x="157" y="64" fill="${palette.accent}" font-family="${sans}" font-size="11" letter-spacing="1.5" text-anchor="middle">${xmlEscape(series.toUpperCase().slice(0, 26))}</text>`
		: "";
	const authorLines = wrapText(author, 20, 2);
	const authorSvg = authorLines
		.map(
			(line, i) =>
				`<text x="157" y="${366 + i * 22}" fill="${palette.accent}" font-family="${sans}" font-size="14" font-weight="500" letter-spacing="1.3" text-anchor="middle">${xmlEscape(line.toUpperCase())}</text>`,
		)
		.join("\n  ");

	return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="${palette.bg}"/>
  <rect x="28" y="24" width="254" height="402" fill="none" stroke="${palette.accent}" stroke-width="1" stroke-opacity="0.45"/>
  <rect x="34" y="30" width="242" height="390" fill="none" stroke="${palette.ink}" stroke-width="0.75" stroke-opacity="0.22"/>
  <line x1="92" y1="308" x2="222" y2="308" stroke="${palette.accent}" stroke-width="1.5" stroke-opacity="0.8"/>
  <polygon points="157,298 164,308 157,318 150,308" fill="${palette.accent}"/>
  ${seriesSvg}
  ${titleSvg}
  ${authorSvg}
  ${spine}
</svg>`;
};

const FONT_CANDIDATES = [
	// macOS
	"/System/Library/Fonts/Supplemental/Georgia.ttf",
	"/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
	"/System/Library/Fonts/Supplemental/Arial.ttf",
	"/System/Library/Fonts/Supplemental/Arial Bold.ttf",
	// Linux
	"/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
	"/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
	"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
	"/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
	"/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
	// Windows
	"C:\\Windows\\Fonts\\georgia.ttf",
	"C:\\Windows\\Fonts\\georgiab.ttf",
	"C:\\Windows\\Fonts\\arial.ttf",
	"C:\\Windows\\Fonts\\arialbd.ttf",
];

const CJK_FONT_CANDIDATES = [
	// macOS
	"/System/Library/Fonts/Supplemental/Songti.ttc",
	"/System/Library/Fonts/Hiragino Sans GB.ttc",
	"/System/Library/Fonts/AppleSDGothicNeo.ttc",
	// Linux
	"/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
	"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
	"/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc",
	"/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
	// Windows
	"C:\\Windows\\Fonts\\msyh.ttc",
	"C:\\Windows\\Fonts\\YuGothR.ttc",
	"C:\\Windows\\Fonts\\malgun.ttf",
];

const HAS_CJK = /[\u3000-\u9fff\uac00-\ud7af]/;

let cachedBaseFonts: string[] | null = null;
let cachedCjkFonts: string[] | null = null;
const resolveFontFiles = (needsCjk: boolean): string[] => {
	if (cachedBaseFonts === null) {
		cachedBaseFonts = FONT_CANDIDATES.filter((file) => existsSync(file));
	}
	if (!needsCjk) return cachedBaseFonts;
	if (cachedCjkFonts === null) {
		cachedCjkFonts = CJK_FONT_CANDIDATES.filter((file) => existsSync(file));
	}
	return [...cachedBaseFonts, ...cachedCjkFonts];
};

/** Renders a 300×450 (2:3) antialiased PNG book cover from SVG via resvg. */
export const buildCoverPng = (variant: number, text?: CoverText): Buffer => {
	const svg = buildCoverSvg(variant, text);
	const needsCjk =
		HAS_CJK.test(text?.title ?? "") ||
		HAS_CJK.test(text?.author ?? "") ||
		HAS_CJK.test(text?.series ?? "");
	const fontFiles = resolveFontFiles(needsCjk);
	const resvg = new Resvg(svg, {
		font:
			fontFiles.length > 0
				? {
						fontFiles,
						loadSystemFonts: false,
						defaultFontFamily: "Georgia",
					}
				: {
						loadSystemFonts: true,
						defaultFontFamily: "Georgia",
					},
	});
	return Buffer.from(resvg.render().asPng());
};

export interface BookFileMeta {
	title: string;
	author: string;
	isbn?: string;
	description?: string;
	language?: string;
	coverPng?: Buffer;
}

/** Builds a valid EPUB 3 file with metadata, optional embedded cover, and one chapter. */
export const buildEpub = (meta: BookFileMeta): Buffer => {
	const title = xmlEscape(meta.title);
	const author = xmlEscape(meta.author);
	const lang = xmlEscape(meta.language ?? "en");
	const isbnLine = meta.isbn
		? `\n    <dc:identifier id="isbn">${xmlEscape(meta.isbn)}</dc:identifier>`
		: "";
	const descLine = meta.description
		? `\n    <dc:description>${xmlEscape(meta.description)}</dc:description>`
		: "";
	const coverMeta = meta.coverPng
		? `\n    <meta name="cover" content="cover-image"/>`
		: "";
	const coverItem = meta.coverPng
		? `\n    <item id="cover-image" href="cover.png" media-type="image/png" properties="cover-image"/>`
		: "";

	const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:00000000-0000-4000-8000-000000000000</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:language>${lang}</dc:language>${isbnLine}${descLine}${coverMeta}
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>${coverItem}
  </manifest>
  <spine>
    <itemref idref="ch1"/>
  </spine>
</package>
`;

	const nav = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>${title}</title></head>
  <body><nav epub:type="toc"><ol><li><a href="chapter1.xhtml">Chapter 1</a></li></ol></nav></body>
</html>
`;

	const chapter = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>${title}</title></head>
  <body><h1>${title}</h1><p>By ${author}.</p><p>${xmlEscape(meta.description ?? "A sample chapter generated for Citadel development.")}</p></body>
</html>
`;

	const container = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

	const entries: ZipEntry[] = [
		{ name: "mimetype", data: Buffer.from("application/epub+zip", "ascii") },
		{ name: "META-INF/container.xml", data: Buffer.from(container, "utf8") },
		{ name: "OEBPS/content.opf", data: Buffer.from(opf, "utf8") },
		{ name: "OEBPS/nav.xhtml", data: Buffer.from(nav, "utf8") },
		{ name: "OEBPS/chapter1.xhtml", data: Buffer.from(chapter, "utf8") },
	];
	if (meta.coverPng) {
		entries.push({ name: "OEBPS/cover.png", data: meta.coverPng });
	}
	return buildStoredZip(entries);
};

const pdfEscape = (value: string): string =>
	value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** Builds a minimal valid single-page PDF with Title/Author metadata. */
export const buildPdf = (
	meta: Pick<BookFileMeta, "title" | "author">,
): Buffer => {
	const stream = `BT /F1 18 Tf 72 720 Td (${pdfEscape(meta.title)}) Tj 0 -28 Td /F1 12 Tf (By ${pdfEscape(meta.author)}) Tj ET\n`;
	const objects = [
		"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
		"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
		"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
		`4 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream\nendobj\n`,
		"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
		`6 0 obj\n<< /Title (${pdfEscape(meta.title)}) /Author (${pdfEscape(meta.author)}) >>\nendobj\n`,
	];

	const parts: string[] = ["%PDF-1.4\n"];
	const offsets: number[] = [0];
	let pos = Buffer.byteLength(parts[0] ?? "", "utf8");
	for (const obj of objects) {
		offsets.push(pos);
		parts.push(obj);
		pos += Buffer.byteLength(obj, "utf8");
	}
	const xrefPos = pos;
	parts.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
	for (let i = 1; i <= objects.length; i++) {
		parts.push(`${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n \n`);
	}
	parts.push(
		`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`,
	);
	return Buffer.from(parts.join(""), "utf8");
};
