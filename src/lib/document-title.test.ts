import { describe, expect, it } from "vitest";
import type { BookPageMatch, SubjectNames } from "@/lib/book-page";
import type { BrowserSessionState } from "@/lib/hooks/use-browser-session";
import { none, some } from "@/lib/option";
import type { SmartShelf } from "@/lib/platform/settings/types";
import type { SessionInfo, SetupStatus } from "@/lib/services/session";
import {
	APP_TITLE,
	browserGateDocumentTitle,
	formatDocumentTitle,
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

const names: SubjectNames = {
	authors: [
		{
			id: "a1",
			name: "Ursula K. Le Guin",
			sortable_name: "Le Guin, Ursula K.",
			book_count: 12,
		},
	],
	series: [{ id: 7, name: "Earthsea", book_count: 6 }],
	tags: [{ id: 3, name: "Fantasy", book_count: 40 }],
	publishers: [{ id: 9, name: "Gollancz", book_count: 20 }],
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

const NO_SUBJECTS: SubjectNames = {
	authors: [],
	series: [],
	tags: [],
	publishers: [],
};

const shelf: SmartShelf = {
	id: "shelf-1",
	name: "Unread sci-fi",
	filter: { query: "", sortOrder: "authorAz", hideRead: true },
};

const allBooks: BookPageMatch = { kind: "page", place: { kind: "allBooks" } };
const noBookPage: BookPageMatch = { kind: "none" };
const shelfPage: BookPageMatch = {
	kind: "page",
	place: { kind: "shelf", id: "shelf-1" },
};

describe("routeDocumentTitle", () => {
	it("defers book pages to the book route", () => {
		expect(
			routeDocumentTitle("/books/42", noBookPage, names, none()),
		).toBeUndefined();
	});

	it("names the settings and list routes", () => {
		expect(routeDocumentTitle("/settings", noBookPage, names, none())).toBe(
			"Settings",
		);
		expect(routeDocumentTitle("/authors", noBookPage, names, none())).toBe(
			"Authors",
		);
		expect(routeDocumentTitle("/series", noBookPage, names, none())).toBe(
			"Series",
		);
		expect(routeDocumentTitle("/tags", noBookPage, names, none())).toBe("Tags");
		expect(routeDocumentTitle("/publishers", noBookPage, names, none())).toBe(
			"Publishers",
		);
		expect(
			routeDocumentTitle("/elsewhere", noBookPage, names, none()),
		).toBeNull();
	});

	it("names All Books and a shelf's page", () => {
		expect(routeDocumentTitle("/", allBooks, names, none())).toBe("All Books");
		expect(
			routeDocumentTitle("/shelves/shelf-1", shelfPage, names, some(shelf)),
		).toBe("Unread sci-fi");
	});

	it("names a subject's page by the subject", () => {
		expect(
			routeDocumentTitle(
				"/authors/a1",
				{ kind: "page", place: { kind: "author", id: "a1" } },
				names,
				none(),
			),
		).toBe("Ursula K. Le Guin");
		expect(
			routeDocumentTitle(
				"/series/7",
				{ kind: "page", place: { kind: "series", id: 7 } },
				names,
				none(),
			),
		).toBe("Earthsea");
		expect(
			routeDocumentTitle(
				"/tags/3",
				{ kind: "page", place: { kind: "tag", id: 3 } },
				names,
				none(),
			),
		).toBe("Fantasy");
		expect(
			routeDocumentTitle(
				"/publishers/9",
				{ kind: "page", place: { kind: "publisher", id: 9 } },
				names,
				none(),
			),
		).toBe("Gollancz");
	});

	it("falls back while a name is unknown or missing", () => {
		expect(
			routeDocumentTitle(
				"/tags/3",
				{ kind: "page", place: { kind: "tag", id: 3 } },
				{ ...NO_SUBJECTS, tags: null },
				none(),
			),
		).toBe("Tag");
		expect(
			routeDocumentTitle(
				"/authors/99",
				{ kind: "page", place: { kind: "author", id: "99" } },
				names,
				none(),
			),
		).toBe("Author");
		expect(
			routeDocumentTitle(
				"/series/abc",
				{ kind: "invalid", subject: "series" },
				names,
				none(),
			),
		).toBe("Series");
		expect(routeDocumentTitle("/shelves/gone", shelfPage, names, none())).toBe(
			"Shelf",
		);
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
