import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Feed, SourceConnection } from "@/bindings";
import { sourceKey } from "@/lib/shelf-sources";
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
	fetchingKeys: [],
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
	it("lists connections that can feed shelves with the real Hardcover logo", () => {
		const html = render(model());
		expect(html).toContain('aria-label="Add source"');
		expect(html).toContain("Hardcover");
		expect(html).toContain("@reader");
		expect(html).toContain('aria-label="Connections"');
		expect(html).toContain('alt="Hardcover"');
	});

	it("offers Connect Hardcover… when there is no usable connection", () => {
		const html = render(
			model({
				connections: [{ ...connection, needsReentry: true }],
			}),
		);
		expect(html).toContain("Connect Hardcover…");
	});

	it("groups reading statuses above lists in sentence case, checked and disabled", () => {
		const feeds = [
			feed("list:9", "Favourites", "list"),
			feed("status:2", "Currently Reading", {
				readingStatus: "currentlyReading",
			}),
			feed("status:1", "Want to Read", { readingStatus: "wantToRead" }),
			feed("status:3", "Read", { readingStatus: "read" }),
		];
		const html = render(
			model({
				feedsBySource: { hardcover: feeds },
				fetchingKeys: [sourceKey("hardcover", "status:2")],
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
		expect(html).toContain("Reading status");
		expect(html).toContain("Lists");
		expect(html.indexOf("Reading status")).toBeLessThan(html.indexOf("Lists"));
		expect(html.indexOf("Currently reading")).toBeLessThan(
			html.indexOf("Favourites"),
		);
		expect(html).not.toContain("Currently Reading");
		expect(html).not.toContain("Want to Read");
		expect(html).toContain('aria-checked="true"');
		expect(html).toContain('aria-disabled="true"');
		expect(html).toContain('aria-label="Loading"');
		expect(html).not.toContain("Loading Currently reading");
		expect(html).toContain('aria-busy="true"');
	});

	it("names the highlighted option on the list, by id", () => {
		const html = render(
			model({
				feedsBySource: {
					hardcover: [
						feed("status:1", "Want to read", { readingStatus: "wantToRead" }),
						feed("status:3", "Read", { readingStatus: "read" }),
					],
				},
			}),
			connection,
		);
		const active = html.match(/aria-activedescendant="([^"]+)"/)?.[1];
		expect(active).toBeDefined();
		const option = html.match(new RegExp(`id="${active}"[^>]*>`))?.[0] ?? "";
		expect(option).toContain('role="option"');
		expect(option).toContain('aria-selected="true"');
		expect(html.match(/id="[^"]+" role="option"/g)?.length).toBe(2);
		expect(html).toMatch(/role="listbox" tabindex="-1"/);
	});

	it("hides a section that has no items", () => {
		const html = render(
			model({
				feedsBySource: {
					hardcover: [
						feed("status:1", "Want to read", {
							readingStatus: "wantToRead",
						}),
					],
				},
			}),
			connection,
		);
		expect(html).toContain("Reading status");
		expect(html).not.toContain(">Lists<");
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
