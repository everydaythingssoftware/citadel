import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlatformProvider } from "@/lib/platform/context";
import { createWebPlatform } from "@/lib/platform/create";
import {
	SourceChipView,
	SourcePopoverView,
	type SourcePopoverModel,
} from "./SourceChipView";

const NOW = 10_000;
const baseModel = (
	overrides: Partial<SourcePopoverModel> = {},
): SourcePopoverModel => ({
	source: "hardcover",
	feedName: "Want to read",
	feedWebUrl: "https://hardcover.app/@reader/books/want-to-read",
	accountName: "reader",
	fetchedAt: NOW - 2 * 60 * 60,
	status: "ok",
	errorMessage: null,
	prepareError: null,
	unmatched: [
		{
			entryId: "1",
			title: "Predictably Irrational",
			authors: ["Dan Ariely", "Second Author"],
			addedAt: null,
			position: 0,
			webUrl: "https://hardcover.app/books/predictably-irrational",
		},
		{
			entryId: "2",
			title: "American War",
			authors: ["Omar El Akkad"],
			addedAt: null,
			position: 1,
			webUrl: "https://hardcover.app/books/american-war",
		},
	],
	loading: false,
	refreshing: false,
	refreshError: null,
	now: NOW,
	...overrides,
});

const noop = () => {};
const actions = {
	onRefresh: noop,
	onReplaceKey: noop,
	onRetry: noop,
	onRemove: noop,
};
const renderPopover = (model: SourcePopoverModel) =>
	renderToStaticMarkup(
		createElement(
			PlatformProvider,
			{ value: createWebPlatform() },
			createElement(SourcePopoverView, { model, actions }),
		),
	);
const renderChip = (model: SourcePopoverModel, phone = false, row = false) =>
	renderToStaticMarkup(
		createElement(SourceChipView, {
			model,
			actions,
			open: false,
			onOpenChange: noop,
			phone,
			row,
		}),
	);

describe("SourceChipView rows", () => {
	it("is a capsule in the bar and a row in the folded list", () => {
		expect(renderChip(baseModel())).not.toContain("data-row");
		expect(renderChip(baseModel(), false, true)).toContain('data-row="true"');
		expect(renderChip(baseModel(), true)).toContain('data-row="true"');
	});
});

describe("SourcePopoverView", () => {
	it("opens the feed from its name and account, and says how fresh it is", () => {
		const html = renderPopover(baseModel());
		expect(html).toContain(">Want to read<");
		expect(html).toContain(
			'href="https://hardcover.app/@reader/books/want-to-read"',
		);
		expect(html).toContain("@reader on Hardcover");
		expect(html).toContain("Updated 2 hours ago");
		expect(html).toContain("Refresh");
		expect(html).not.toContain("Hardcover \u00b7");
		expect(html).not.toContain("View on Hardcover");
		expect(html).not.toContain("Remove source");
		expect(html).not.toContain("\u00b7");
	});

	it("collapses the unmatched list and links each book to the source", () => {
		const html = renderPopover(baseModel());
		expect(html).toContain("<details");
		expect(html).not.toContain("<details open");
		expect(html).toContain("2 books aren&#x27;t in this library");
		expect(html).toContain("Predictably Irrational");
		expect(html).toContain("Dan Ariely");
		expect(html).not.toContain("↗");
		expect(html).not.toContain("Second Author");
		expect(html).toContain(
			'href="https://hardcover.app/books/predictably-irrational"',
		);
	});

	it("names the feed and account, opening the feed without link styling", () => {
		const html = renderPopover(baseModel());
		expect(html).toContain("on Hardcover");
		expect(html).toContain('title="Open in Hardcover"');
		expect(html).toContain("(opens in browser)");
		expect(html).toContain(">Refresh<");
		expect(html).not.toContain("↗");
		expect(html).not.toContain("\u00b7");
	});

	it("shows a stale state with Replace key… and Retry", () => {
		const html = renderPopover(
			baseModel({
				status: "stale",
				errorMessage: "Hardcover rejected the API key. Replace it in Settings.",
			}),
		);
		expect(html).toContain("Hardcover rejected the API key");
		expect(html).toContain("Replace key…");
		expect(html).toContain("Retry");
	});

	it("shows a failed state with what went wrong and Retry", () => {
		const html = renderPopover(
			baseModel({
				status: "failed",
				errorMessage: "Hardcover is rate limiting requests",
			}),
		);
		expect(html).toContain("Hardcover is rate limiting requests");
		expect(html).toContain("Retry");
	});

	it("shows a prepare failure and a fetching state", () => {
		const failed = renderPopover(
			baseModel({
				status: null,
				fetchedAt: null,
				prepareError: "Couldn't reach Hardcover",
			}),
		);
		expect(failed).toContain("Couldn&#x27;t reach Hardcover");
		expect(failed).toContain("Retry");
		const loading = renderPopover(baseModel({ loading: true }));
		expect(loading).toContain("Fetching…");
		expect(loading).toMatch(/disabled/);
	});

	it("says a never-fetched feed is not updated yet, with or without an account", () => {
		expect(
			renderPopover(baseModel({ status: null, fetchedAt: null })),
		).toContain("Not updated yet");
		const linked = renderPopover(baseModel({ fetchedAt: null }));
		expect(linked).toContain("@reader on Hardcover");
		expect(linked).toContain("Not updated yet");
		expect(linked).not.toContain("fetched");
	});

	it("shows refreshing and human cap messages in place", () => {
		const refreshing = renderPopover(baseModel({ refreshing: true }));
		expect(refreshing).toContain("Refreshing…");
		expect(refreshing).toMatch(/disabled/);
		const capped = renderPopover(
			baseModel({
				refreshError: "You can refresh again in about 10 minutes.",
			}),
		);
		expect(capped).toContain('role="alert"');
		expect(capped).toContain("You can refresh again in about 10 minutes.");
	});
});

describe("SourceChipView", () => {
	it("shows the logo, feed name and × remove, with no Hardcover text label", () => {
		const html = renderChip(baseModel());
		expect(html).toContain('alt="Hardcover"');
		expect(html).toContain(">Want to read<");
		expect(html).toContain('aria-label="Remove Want to read source"');
		expect(html).toContain('aria-expanded="false"');
		expect(html).not.toContain("Hardcover \u00b7");
		expect(html).not.toContain("2 books");
	});

	it("replaces the logo with a spinner while loading and tones errors", () => {
		const loading = renderChip(baseModel({ loading: true }));
		expect(loading).toContain('aria-label="Loading"');
		expect(loading).not.toContain("Loading Want to read");
		expect(loading).toContain('aria-busy="true"');
		expect(loading).not.toContain('alt="Hardcover"');
		expect(loading).not.toContain("data-error");
		const failed = renderChip(
			baseModel({ status: "failed", errorMessage: "Offline" }),
		);
		expect(failed).toContain("data-error");
		const prepareFailed = renderChip(
			baseModel({ status: null, prepareError: "Offline" }),
		);
		expect(prepareFailed).toContain("data-error");
	});

	it("renders the × as a row button on a phone", () => {
		const html = renderChip(baseModel(), true);
		expect(html).toContain("data-row");
		expect(html).toContain("data-phone");
	});
});
