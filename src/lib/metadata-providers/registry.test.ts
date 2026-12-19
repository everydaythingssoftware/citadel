import { describe, expect, it } from "vitest";
import type { BookMetadata } from "@/bindings";
import { deepLinkFor, deepLinkForIdentifier } from "./registry";

const hardcover: BookMetadata = {
	provider: "hardcover",
	provider_id: "900",
	identifier_label: "hardcover",
	title: "Dune",
	subtitle: null,
	authors: ["Frank Herbert"],
	isbn: null,
	release_year: 1965,
	description: null,
	cover_id: null,
	publisher: null,
	subjects: [],
	genre_candidates: [],
	language_code: null,
	slug: "dune",
};

describe("Hardcover deep links", () => {
	it("uses stable id URLs and accepts older slug identifiers", () => {
		expect(deepLinkFor(hardcover)).toBe("https://hardcover.app/id/book/900");
		expect(deepLinkFor({ ...hardcover, provider_id: "", slug: "dune" })).toBe(
			"https://hardcover.app/books/dune",
		);
		expect(deepLinkForIdentifier("hardcover", "900")).toBe(
			"https://hardcover.app/id/book/900",
		);
		expect(deepLinkForIdentifier("hardcover", "dune")).toBe(
			"https://hardcover.app/books/dune",
		);
		expect(deepLinkForIdentifier("hardcover", "not a slug!")).toBeNull();
		expect(
			deepLinkFor({
				...hardcover,
				provider_id: "meditations",
				slug: "meditations",
			}),
		).toBe("https://hardcover.app/books/meditations");
	});
});
