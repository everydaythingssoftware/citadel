import { describe, expect, it } from "vitest";
import type {
	SmartShelf,
	SmartShelfFilter,
} from "@/lib/platform/settings/types";
import {
	addBooks,
	moveMembers,
	hasMembers,
	membersChanged,
	includedOf,
	leaveOut,
	NO_MEMBERS,
	putBack,
	removeBooks,
	shelfMembers,
	shelvesToAddTo,
	unInclude,
	withMembers,
} from "./shelf-members";

const base: SmartShelfFilter = {
	query: "",
	sortOrder: "authorAz",
	hideRead: false,
};

describe("shelf members", () => {
	it("reads shelves saved without them as none", () => {
		expect(shelfMembers(base)).toEqual(NO_MEMBERS);
		expect(hasMembers(NO_MEMBERS)).toBe(false);
	});

	it("adds books by hand, putting back any left out", () => {
		const members = addBooks({ included: ["1"], excluded: ["2", "3"] }, [
			"2",
			"4",
			"1",
		]);
		expect(members).toEqual({ included: ["1", "2", "4"], excluded: ["3"] });
	});

	it("leaves out books the rules keep and un-adds books added by hand", () => {
		const members = removeBooks(
			{ included: ["1", "2"], excluded: [] },
			["1", "2", "3"],
			(id) => id === "2",
		);
		// 1 was added by hand only; 2 was added and kept by the rules too; 3
		// is on the shelf by its rules.
		expect(members).toEqual({ included: [], excluded: ["2", "3"] });
	});

	it("undoes each row of the lists", () => {
		const members = { included: ["1", "2"], excluded: ["3"] };
		expect(unInclude(members, "1")).toEqual({
			included: ["2"],
			excluded: ["3"],
		});
		expect(putBack(members, "3")).toEqual({
			included: ["1", "2"],
			excluded: [],
		});
		expect(includedOf(members, ["2", "3"])).toEqual(["2"]);
	});

	it("stores members on the filter, scoped to the library", () => {
		const stored = withMembers(
			base,
			{ included: ["1"], excluded: [] },
			"lib-1",
		);
		expect(stored).toEqual({
			...base,
			includedBookIds: ["1"],
			libraryId: "lib-1",
		});
		expect(withMembers(stored, NO_MEMBERS, "lib-1")).toEqual({
			...base,
			libraryId: "lib-1",
		});
		expect(
			withMembers(
				{ ...base, libraryId: "lib-0" },
				addBooks(NO_MEMBERS, ["5"]),
				"lib-1",
			).libraryId,
		).toBe("lib-0");
	});

	it("lists this library's shelves to add to in the sidebar's order", () => {
		const shelf = (
			id: string,
			name: string,
			libraryId?: string,
		): SmartShelf => ({
			id,
			name,
			filter: { ...base, ...(libraryId !== undefined && { libraryId }) },
		});
		expect(
			shelvesToAddTo(
				[
					shelf("1", "Unread"),
					shelf("2", "French fantasy", "lib-1"),
					shelf("3", "Elsewhere", "lib-2"),
				],
				"lib-1",
			).map((entry) => entry.name),
		).toEqual(["Unread", "French fantasy"]);
	});
});

describe("a member chip's operator", () => {
	it("moves every book to the other list, losing none already there", () => {
		const members = { included: ["1", "2"], excluded: ["2", "3"] };
		expect(moveMembers(members, "included")).toEqual({
			included: [],
			excluded: ["2", "3", "1"],
		});
		expect(moveMembers(members, "excluded")).toEqual({
			included: ["1", "2", "3"],
			excluded: [],
		});
	});
});

describe("leaveOut", () => {
	it("leaves books out and no longer adds them by hand", () => {
		expect(
			leaveOut({ included: ["1", "2"], excluded: ["3"] }, ["2", "4", "3"]),
		).toEqual({ included: ["1"], excluded: ["3", "2", "4"] });
	});
});

describe("members changed while editing", () => {
	it("tells Revert whether there are books to put back", () => {
		const start = { included: ["a", "b"], excluded: ["x"] };
		expect(
			membersChanged(start, { included: ["b", "a"], excluded: ["x"] }),
		).toBe(false);
		expect(membersChanged(start, { included: ["a"], excluded: ["x"] })).toBe(
			true,
		);
		expect(
			membersChanged(start, { included: ["a", "b"], excluded: ["x", "y"] }),
		).toBe(true);
		expect(membersChanged(start, { included: ["a", "b"], excluded: [] })).toBe(
			true,
		);
	});
});
