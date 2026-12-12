import { describe, expect, it } from "vitest";
import { formatLongDate } from "@/lib/dates";
import { formatBackupDate } from "./copy";

describe("formatBackupDate", () => {
	const now = new Date("2026-10-28T12:00:00");

	it("leaves out the year when it's this year", () => {
		const date = formatBackupDate("2026-10-12T12:00:00", now);
		expect(date).toBe(formatLongDate(new Date(2026, 9, 12, 12), now));
		expect(date).not.toContain("2026");
	});

	it("keeps the year otherwise", () => {
		const date = formatBackupDate("2025-10-12T12:00:00", now);
		expect(date).toBe(formatLongDate(new Date(2025, 9, 12, 12), now));
		expect(date).toContain("2025");
	});

	it("has nothing to say without a date", () => {
		expect(formatBackupDate(null, now)).toBeNull();
	});
});
