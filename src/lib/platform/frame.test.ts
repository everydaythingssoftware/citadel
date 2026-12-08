import { describe, expect, it } from "vitest";
import { frameFor } from "./frame";

describe("frameFor", () => {
	it("gives the Windows desktop app its own frame", () => {
		expect(frameFor({ os: "windows", desktop: true })).toBe("windows");
	});

	it("gives the browser the Mac's frame, even on Windows", () => {
		expect(frameFor({ os: "windows", desktop: false })).toBe("mac");
		expect(frameFor({ os: "macos", desktop: false })).toBe("mac");
	});

	it("follows a valid override and ignores anything else", () => {
		expect(frameFor({ os: "macos", desktop: true, override: "windows" })).toBe(
			"windows",
		);
		expect(frameFor({ os: "macos", desktop: true, override: "gtk" })).toBe(
			"mac",
		);
	});
});
