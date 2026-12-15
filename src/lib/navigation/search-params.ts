/**
 * Clean URL search-param serialization for TanStack Router.
 *
 * Replaces TanStack Router's default JSON-encoded search params
 * (`?series=%5B13%2C12%5D&anyOf=%5B%22series%22%5D`) with readable
 * comma-separated lists (`?series=13,12&anyOf=series`). Only structured
 * filter-group `rules` use JSON.
 */

const NUMERIC_ARRAY_KEYS = new Set([
	"series",
	"tags",
	"publishers",
	"notSeries",
	"notTags",
	"notPublishers",
]);

const STRING_ARRAY_KEYS = new Set([
	"authors",
	"notAuthors",
	"anyOf",
	"empty",
	"notEmpty",
]);

const encodePart = (value: string | number): string =>
	encodeURIComponent(String(value));

const decodePart = (raw: string): string | null => {
	try {
		return decodeURIComponent(raw.replace(/\+/g, " "));
	} catch {
		return null;
	}
};

const parseInteger = (raw: string): number | null => {
	if (raw.length === 0) return null;
	const parsed = Number(raw);
	return Number.isInteger(parsed) ? parsed : null;
};

/** Serializes router search params to a clean query string (`?a=1,2&b=foo`). */
export const stringifySearchParams = (
	search: Record<string, unknown>,
): string => {
	const parts: string[] = [];
	for (const [key, value] of Object.entries(search)) {
		if (value === undefined || value === null) continue;
		const encodedKey = encodeURIComponent(key);
		if (Array.isArray(value)) {
			if (value.length === 0) continue;
			const joined = value
				.filter(
					(entry): entry is string | number =>
						typeof entry === "string" || typeof entry === "number",
				)
				.map(encodePart)
				.join(",");
			if (joined.length > 0) parts.push(`${encodedKey}=${joined}`);
			continue;
		}
		if (typeof value === "object") {
			parts.push(`${encodedKey}=${encodeURIComponent(JSON.stringify(value))}`);
			continue;
		}
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "boolean"
		) {
			if (value === "") continue;
			parts.push(`${encodedKey}=${encodeURIComponent(String(value))}`);
		}
	}
	return parts.length === 0 ? "" : `?${parts.join("&")}`;
};

/** Parses a clean query string into router search params. */
export const parseSearchParams = (
	searchStr: string,
): Record<string, unknown> => {
	const trimmed = searchStr.startsWith("?") ? searchStr.slice(1) : searchStr;
	if (trimmed.length === 0) return {};
	const result: Record<string, unknown> = {};
	for (const segment of trimmed.split("&")) {
		if (segment.length === 0) continue;
		const eq = segment.indexOf("=");
		const rawKey = eq === -1 ? segment : segment.slice(0, eq);
		const rawValue = eq === -1 ? "" : segment.slice(eq + 1);
		const key = decodePart(rawKey);
		if (key === null || key.length === 0 || rawValue.length === 0) continue;
		if (NUMERIC_ARRAY_KEYS.has(key)) {
			const values: number[] = [];
			for (const part of rawValue.split(",")) {
				const decoded = decodePart(part);
				if (decoded === null) continue;
				const parsed = parseInteger(decoded);
				if (parsed !== null) values.push(parsed);
			}
			if (values.length > 0) result[key] = values;
			continue;
		}
		if (STRING_ARRAY_KEYS.has(key)) {
			const values: string[] = [];
			for (const part of rawValue.split(",")) {
				const decoded = decodePart(part);
				if (decoded !== null && decoded.length > 0) values.push(decoded);
			}
			if (values.length > 0) result[key] = values;
			continue;
		}
		const decoded = decodePart(rawValue);
		if (decoded === null) continue;
		if (key === "rules") {
			try {
				result[key] = JSON.parse(decoded);
			} catch {
				// Ignore invalid JSON rules.
			}
			continue;
		}
		result[key] = decoded;
	}
	return result;
};
