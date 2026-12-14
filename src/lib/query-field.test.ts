import { describe, expect, it } from "vitest";
import { none, some } from "./option";
import {
	CLEAN_QUERY_FIELD,
	carryQuery,
	leaveQuery,
	type QueryField,
	queryArrived,
	queryFieldText,
	settleQuery,
	typeQuery,
	unwrittenQuery,
} from "./query-field";

const typed = (text: string): QueryField => ({ kind: "typed", text });
const sent = (text: string): QueryField => ({ kind: "sent", text });

describe("queryFieldText", () => {
	it("shows the URL's text while nothing is being typed", () => {
		expect(queryFieldText(CLEAN_QUERY_FIELD, "dragon")).toBe("dragon");
		expect(queryFieldText(CLEAN_QUERY_FIELD, "")).toBe("");
	});

	it("shows what was typed while the URL is behind", () => {
		expect(queryFieldText(typed("drag"), "dra")).toBe("drag");
		expect(queryFieldText(sent("drag"), "dra")).toBe("drag");
		expect(queryFieldText(typed(""), "dragon")).toBe("");
	});
});

describe("typing", () => {
	it("shows at once and waits to be written", () => {
		const field = typeQuery("d");
		expect(queryFieldText(field, "")).toBe("d");
		expect(unwrittenQuery(field)).toEqual(some("d"));
	});

	it("replaces what was typed before the pause ended", () => {
		expect(unwrittenQuery(typeQuery("dr"))).toEqual(some("dr"));
	});

	it("has nothing unwritten once sent, or when clean", () => {
		expect(unwrittenQuery(sent("d"))).toEqual(none());
		expect(unwrittenQuery(CLEAN_QUERY_FIELD)).toEqual(none());
	});
});

describe("settleQuery", () => {
	it("writes typed text the URL doesn't hold, and keeps showing it", () => {
		const settled = settleQuery(typed("dragon"), "");
		expect(settled.write).toEqual(some("dragon"));
		expect(settled.field).toEqual(sent("dragon"));
		expect(queryFieldText(settled.field, "")).toBe("dragon");
	});

	it("writes nothing when the text came back to what the URL holds", () => {
		expect(settleQuery(typed("dragon"), "dragon")).toEqual({
			field: CLEAN_QUERY_FIELD,
			write: none(),
		});
	});

	it("writes an emptied field", () => {
		expect(settleQuery(typed(""), "dragon").write).toEqual(some(""));
	});

	it("keeps spaces: the URL holds what the field shows", () => {
		expect(settleQuery(typed("dragon "), "dragon").write).toEqual(
			some("dragon "),
		);
	});

	it("writes nothing twice, and nothing when nothing was typed", () => {
		expect(settleQuery(sent("dragon"), "")).toEqual({
			field: sent("dragon"),
			write: none(),
		});
		expect(settleQuery(CLEAN_QUERY_FIELD, "x")).toEqual({
			field: CLEAN_QUERY_FIELD,
			write: none(),
		});
	});
});

describe("queryArrived", () => {
	it("shows the URL again once written text has arrived", () => {
		const field = queryArrived(sent("dragon"));
		expect(field).toEqual(CLEAN_QUERY_FIELD);
		expect(queryFieldText(field, "dragon")).toBe("dragon");
	});

	it("follows the URL when something else replaced the text", () => {
		expect(queryFieldText(queryArrived(sent("dragon")), "wizard")).toBe(
			"wizard",
		);
	});

	it("keeps text typed since the write, which is newer than the URL", () => {
		// "dra" was written; "drag" was typed before it arrived.
		const field = queryArrived(typed("drag"));
		expect(field).toEqual(typed("drag"));
		expect(queryFieldText(field, "dra")).toBe("drag");
		expect(settleQuery(field, "dra").write).toEqual(some("drag"));
	});

	it("leaves a clean field clean", () => {
		expect(queryArrived(CLEAN_QUERY_FIELD)).toBe(CLEAN_QUERY_FIELD);
	});
});

describe("carryQuery", () => {
	it("counts typed text as written when a navigation took it along", () => {
		const field = carryQuery(typed("dragon"), "");
		expect(field).toEqual(sent("dragon"));
		expect(unwrittenQuery(field)).toEqual(none());
		expect(settleQuery(field, "").write).toEqual(none());
	});

	it("is clean at once when the URL already holds the text", () => {
		expect(carryQuery(typed("dragon"), "dragon")).toEqual(CLEAN_QUERY_FIELD);
	});

	it("changes nothing when nothing was being typed", () => {
		expect(carryQuery(CLEAN_QUERY_FIELD, "x")).toBe(CLEAN_QUERY_FIELD);
		expect(carryQuery(sent("x"), "")).toEqual(sent("x"));
	});
});

describe("the awkward orders of events", () => {
	it("type, then Back before the pause ends: the text is dropped, not written", () => {
		const left = leaveQuery();
		expect(unwrittenQuery(left)).toEqual(none());
		// The pause's timer, had it still fired, would find nothing to write.
		expect(settleQuery(left, "earlier").write).toEqual(none());
		// And the field shows the entry Back went to.
		expect(queryFieldText(left, "earlier")).toBe("earlier");
	});

	it("type, pause, type again, pause: each pause writes the latest text once", () => {
		const first = settleQuery(typeQuery("dra"), "");
		expect(first.write).toEqual(some("dra"));
		const arrived = queryArrived(first.field);
		const second = settleQuery(typeQuery("dragon"), "dra");
		expect(arrived).toEqual(CLEAN_QUERY_FIELD);
		expect(second.write).toEqual(some("dragon"));
	});

	it("Escape clears at once, whatever was waiting", () => {
		// Typed "dragon" over a URL that says "dra"; Escape before the pause.
		const cleared = settleQuery(typeQuery(""), "dra");
		expect(cleared.write).toEqual(some(""));
		expect(queryFieldText(cleared.field, "dra")).toBe("");
	});

	it("Escape in a field whose URL is already empty writes nothing", () => {
		// Typed "d" and pressed Escape before it was ever written.
		expect(settleQuery(typeQuery(""), "")).toEqual({
			field: CLEAN_QUERY_FIELD,
			write: none(),
		});
	});

	it("write, then Back before it arrives: the field follows Back's entry", () => {
		const sentField = settleQuery(typeQuery("dragon"), "").field;
		expect(queryFieldText(leaveQuery(), "earlier")).toBe("earlier");
		expect(sentField).toEqual(sent("dragon"));
	});
});
