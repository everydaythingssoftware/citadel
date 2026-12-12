import { describe, expect, it } from "vitest";
import { formatLongDate, formatShortDate, formatStoredDate } from "./dates";

describe("formatStoredDate", () => {
	it("is null for a missing or unreadable date", () => {
		expect(formatStoredDate(null)).toBeNull();
		expect(formatStoredDate(undefined)).toBeNull();
		expect(formatStoredDate("not a date")).toBeNull();
	});

	it("names the year", () => {
		expect(formatStoredDate("2025-03-12T10:00:00Z")).toContain("2025");
	});

	it("reads a bare date as that calendar day", () => {
		expect(formatStoredDate("2025-03-12")).toBe(
			formatShortDate(new Date(2025, 2, 12)),
		);
	});
});

describe("formatLongDate", () => {
	const now = new Date(2026, 9, 28);

	it("leaves out the year when it's this year", () => {
		const date = new Date(2026, 9, 12);
		expect(formatLongDate(date, now)).toBe(
			date.toLocaleDateString(undefined, { month: "long", day: "numeric" }),
		);
		expect(formatLongDate(date, now)).not.toContain("2026");
	});

	it("keeps the year otherwise", () => {
		const date = new Date(2025, 9, 12);
		expect(formatLongDate(date, now)).toBe(
			date.toLocaleDateString(undefined, { dateStyle: "long" }),
		);
		expect(formatLongDate(date, now)).toContain("2025");
	});
});
