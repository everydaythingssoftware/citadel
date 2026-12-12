import { describe, expect, it } from "vitest";
import { formatShortDate, formatStoredDate } from "./dates";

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
