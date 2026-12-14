import { describe, expect, it } from "vitest";
import type { BrowserSessionState } from "@/lib/hooks/use-browser-session";
import type { SessionInfo, SetupStatus } from "@/lib/services/session";
import {
	APP_TITLE,
	browserGateDocumentTitle,
	formatDocumentTitle,
	type RouteTitleNames,
	routeDocumentTitle,
} from "./document-title";

const readySetup: SetupStatus = {
	administratorExists: true,
	libraryConfigured: true,
	libraryAvailable: true,
};

const readerSession: SessionInfo = {
	user: { id: "u1", username: "reader" },
	administrator: false,
	libraryAccess: true,
};

const adminSession: SessionInfo = {
	user: { id: "u0", username: "admin" },
	administrator: true,
	libraryAccess: true,
};

const names: RouteTitleNames = {
	authors: [{ id: "a1", name: "Ursula K. Le Guin" }],
	series: [{ id: 7, name: "Earthsea" }],
	tags: [{ id: 3, name: "Fantasy" }],
	publishers: [{ id: 9, name: "Gollancz" }],
};

describe("formatDocumentTitle", () => {
	it("returns Citadel alone when no page title is given", () => {
		expect(formatDocumentTitle()).toBe(APP_TITLE);
		expect(formatDocumentTitle(null)).toBe(APP_TITLE);
		expect(formatDocumentTitle("")).toBe(APP_TITLE);
		expect(formatDocumentTitle("   ")).toBe(APP_TITLE);
	});

	it("returns trimmed non-empty titles as-is", () => {
		expect(formatDocumentTitle("All Books")).toBe("All Books");
		expect(formatDocumentTitle("  Ursula K. Le Guin  ")).toBe(
			"Ursula K. Le Guin",
		);
		expect(formatDocumentTitle("The Citadel")).toBe("The Citadel");
	});
});

describe("routeDocumentTitle", () => {
	it("defers book pages to the book route", () => {
		expect(routeDocumentTitle("/books/42", {}, names)).toBeUndefined();
	});

	it("names the settings and section routes", () => {
		expect(routeDocumentTitle("/settings", {}, names)).toBe("Settings");
		expect(routeDocumentTitle("/", {}, names)).toBe("All Books");
		expect(routeDocumentTitle("/authors", {}, names)).toBe("Authors");
		expect(routeDocumentTitle("/series", {}, names)).toBe("Series");
		expect(routeDocumentTitle("/tags", {}, names)).toBe("Tags");
		expect(routeDocumentTitle("/publishers", {}, names)).toBe("Publishers");
	});

	it("prefers an open shelf name over route filters on /", () => {
		expect(
			routeDocumentTitle(
				"/",
				{ author_id: "a1" },
				{ ...names, openShelfName: "Favorites" },
			),
		).toBe("Favorites");
	});

	it("names deep-linked author, series, tag, and publisher views", () => {
		expect(routeDocumentTitle("/", { author_id: "a1" }, names)).toBe(
			"Ursula K. Le Guin",
		);
		expect(routeDocumentTitle("/", { series_id: 7 }, names)).toBe("Earthsea");
		expect(routeDocumentTitle("/", { tag_id: 3 }, names)).toBe("Fantasy");
		expect(routeDocumentTitle("/", { publisher_id: 9 }, names)).toBe(
			"Gollancz",
		);
		expect(
			routeDocumentTitle(
				"/",
				{ tag_id: 3 },
				{ ...names, tags: null, publishers: null },
			),
		).toBe("Tag");
	});
});

describe("browserGateDocumentTitle", () => {
	it("resets to Citadel for loading and server error states", () => {
		const states: BrowserSessionState[] = [
			{ status: "checking" },
			{ status: "unreachable", error: "offline" },
			{ status: "unwell", error: "db error" },
			{ status: "wrongAddress", error: "wrong host" },
		];
		for (const state of states) {
			expect(browserGateDocumentTitle(state, false)).toBeNull();
		}
	});

	it("names the administrator setup and sign-in screens", () => {
		expect(
			browserGateDocumentTitle(
				{ status: "needsAdministrator", error: null, pending: false },
				false,
			),
		).toBe("Set up Citadel");
		expect(
			browserGateDocumentTitle(
				{
					status: "signedOut",
					setup: readySetup,
					error: null,
					pending: false,
				},
				false,
			),
		).toBe("Sign in to Citadel");
	});

	it("defers to WebSetupFlow when an administrator must configure the library", () => {
		expect(
			browserGateDocumentTitle(
				{
					status: "signedIn",
					session: adminSession,
					setup: { ...readySetup, libraryConfigured: false },
				},
				true,
			),
		).toBeUndefined();
		expect(
			browserGateDocumentTitle(
				{
					status: "signedIn",
					session: adminSession,
					setup: { ...readySetup, libraryAvailable: false },
				},
				true,
			),
		).toBeUndefined();
	});

	it("resets to Citadel when a signed-in reader cannot access the library", () => {
		expect(
			browserGateDocumentTitle(
				{
					status: "signedIn",
					session: { ...readerSession, libraryAccess: false },
					setup: readySetup,
				},
				true,
			),
		).toBeNull();
		expect(
			browserGateDocumentTitle(
				{
					status: "signedIn",
					session: readerSession,
					setup: readySetup,
				},
				false,
			),
		).toBeNull();
	});

	it("defers to the signed-in library once access is ready", () => {
		expect(
			browserGateDocumentTitle(
				{
					status: "signedIn",
					session: readerSession,
					setup: readySetup,
				},
				true,
			),
		).toBeUndefined();
	});
});
