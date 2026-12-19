import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Feed, SourceConnection } from "@/bindings";
import {
	FilterSourcePicker,
	type FilterSourceMenuModel,
} from "./FilterSourcePicker";

const connection: SourceConnection = {
	source: "hardcover",
	displayName: "Hardcover",
	accountName: "reader",
	capabilities: ["shelfFeeds"],
	createdAt: 100,
	verifiedAt: 100,
	needsReentry: false,
};

const feed = (id: string, name: string, kind: Feed["kind"]): Feed => ({
	id,
	name,
	kind,
	entryCount: null,
	updatedAt: null,
	webUrl: null,
});

const model = (
	overrides: Partial<FilterSourceMenuModel> = {},
): FilterSourceMenuModel => ({
	shelfId: "s1",
	added: [],
	hasKey: true,
	connections: [connection],
	connectionsLoading: false,
	connectionsError: null,
	feedsBySource: {},
	feedsLoading: null,
	feedsError: null,
	loadConnections: () => {},
	loadFeeds: () => {},
	onAddFeed: () => {},
	onConnect: () => {},
	...overrides,
});

const noop = () => {};
const render = (
	menu: FilterSourceMenuModel,
	initialSelected: SourceConnection | null = null,
) =>
	renderToStaticMarkup(
		createElement(FilterSourcePicker, {
			menu,
			onBack: noop,
			onClose: noop,
			initialSelected,
		}),
	);

describe("FilterSourcePicker", () => {
	it("lists connections that can feed shelves", () => {
		const html = render(model());
		expect(html).toContain('aria-label="Add source"');
		expect(html).toContain("Hardcover");
		expect(html).toContain("@reader");
		expect(html).toContain('aria-label="Connections"');
	});

	it("offers Connect Hardcover… when there is no usable connection", () => {
		const html = render(
			model({
				connections: [{ ...connection, needsReentry: true }],
			}),
		);
		expect(html).toContain("Connect Hardcover…");
	});

	it("lists reading statuses before lists and ticks feeds already on the shelf", () => {
		const feeds = [
			feed("list:9", "Favourites", "list"),
			feed("status:1", "Want to read", { readingStatus: "wantToRead" }),
			feed("status:3", "Read", { readingStatus: "read" }),
		];
		const html = render(
			model({
				feedsBySource: { hardcover: feeds },
				added: [
					{
						source: "hardcover",
						feedId: "status:1",
						feedName: "Want to read",
						feedWebUrl: null,
					},
				],
			}),
			connection,
		);
		const want = html.indexOf("Want to read");
		const read = html.indexOf("Read");
		const list = html.indexOf("Favourites");
		expect(want).toBeGreaterThan(-1);
		expect(read).toBeGreaterThan(want);
		expect(list).toBeGreaterThan(read);
		expect(html).toContain('aria-checked="true"');
	});

	it("shows loading and error states", () => {
		expect(
			render(model({ connections: [], connectionsLoading: true })),
		).toContain("Loading connections…");
		expect(
			render(model({ connections: [], connectionsError: "Offline" })),
		).toContain("Offline");
	});
});
