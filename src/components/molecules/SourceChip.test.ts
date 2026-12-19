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
	unmatched: [
		{
			entryId: "1",
			title: "Predictably Irrational",
			authors: ["Dan Ariely"],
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
	refreshing: false,
	refreshError: null,
	now: NOW,
	...overrides,
});

const noop = () => {};
const renderPopover = (model: SourcePopoverModel) =>
	renderToStaticMarkup(
		createElement(
			PlatformProvider,
			{ value: createWebPlatform() },
			createElement(SourcePopoverView, {
				model,
				actions: {
					onRefresh: noop,
					onReplaceKey: noop,
					onRemove: noop,
				},
			}),
		),
	);

describe("SourcePopoverView", () => {
	it("shows the feed, account, refresh time, unmatched books and remove", () => {
		const html = renderPopover(baseModel());
		expect(html).toContain("Hardcover · Want to read");
		expect(html).toContain("View on Hardcover");
		expect(html).toContain("https://hardcover.app/@reader/books/want-to-read");
		expect(html).toContain("@reader");
		expect(html).toContain("updated 2 h ago");
		expect(html).toContain("Refresh");
		expect(html).toContain("2 books aren&#x27;t in this library");
		expect(html).toContain("Predictably Irrational");
		expect(html).toContain("Dan Ariely");
		expect(html).toContain(
			"https://hardcover.app/books/predictably-irrational",
		);
		expect(html).toContain("Remove source");
	});

	it("shows a stale state with the error and Replace key…", () => {
		const html = renderPopover(
			baseModel({
				status: "stale",
				errorMessage: "Hardcover rejected the API key. Replace it in Settings.",
			}),
		);
		expect(html).toContain("Hardcover rejected the API key");
		expect(html).toContain("Replace key…");
		expect(html).toContain("Remove source");
	});

	it("shows a failed state with what went wrong and Replace key…", () => {
		const html = renderPopover(
			baseModel({
				status: "failed",
				errorMessage: "Hardcover is rate limiting requests",
			}),
		);
		expect(html).toContain("Hardcover is rate limiting requests");
		expect(html).toContain("Replace key…");
	});

	it("shows refreshing and capped refresh states in place", () => {
		const refreshing = renderPopover(baseModel({ refreshing: true }));
		expect(refreshing).toContain("Refreshing…");
		expect(refreshing).toMatch(/disabled/);
		const capped = renderPopover(
			baseModel({
				refreshError:
					"Refreshing Hardcover is limited to 3 times every 10 minutes — try again in 300s.",
			}),
		);
		expect(capped).toContain('role="alert"');
		expect(capped).toContain("try again in 300s");
	});

	it("shows a newly added source waiting for Save", () => {
		const html = renderPopover(
			baseModel({ status: null, fetchedAt: null, accountName: null }),
		);
		expect(html).toContain("Hardcover · Want to read");
		expect(html).toContain("Not saved yet");
		expect(html).not.toContain("Refreshing");
		expect(html).not.toContain("books aren&#x27;t in this library");
		expect(html).toContain("Remove source");
	});

	it("renders the chip with its icon and feed label", () => {
		const html = renderToStaticMarkup(
			createElement(SourceChipView, {
				model: baseModel(),
				actions: { onRefresh: noop, onReplaceKey: noop, onRemove: noop },
				open: false,
				onOpenChange: noop,
				phone: false,
			}),
		);
		expect(html).toContain("Hardcover · Want to read");
		expect(html).toContain('aria-label="Hardcover"');
		expect(html).not.toContain("2 books");
	});
});
