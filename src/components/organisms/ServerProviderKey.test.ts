import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/account", () => ({ accountService: {} }));

import {
	CREDENTIAL_BUSY,
	type ProviderCredentialController,
} from "@/lib/hooks/use-provider-credentials";
import {
	removeKeyDescription,
	ServerProviderKey,
	serverKeyStatus,
} from "./ServerProviderKey";

const controller = (
	overrides: Partial<ProviderCredentialController> = {},
): ProviderCredentialController => ({
	saved: {
		provider: "hardcover",
		displayName: "Hardcover",
		accountName: "sample-reader",
		createdAt: new Date(2026, 0, 1),
		verifiedAt: null,
		needsReentry: false,
	},
	loading: false,
	busy: CREDENTIAL_BUSY.idle,
	notice: null,
	save: async () => true,
	test: async () => {},
	remove: async () => {},
	...overrides,
});

describe("serverKeyStatus", () => {
	it("names the account the way a source's popover does", () => {
		expect(serverKeyStatus(controller())).toBe("Connected as @sample-reader");
	});
});

describe("removeKeyDescription", () => {
	it("says linked shelves keep their books, lookups stop, and nothing else changes", () => {
		expect(removeKeyDescription("Hardcover", true)).toBe(
			"Shelves linked to Hardcover keep their books but stop updating until you add a key again. Hardcover metadata lookups stop. Nothing else in your library changes.",
		);
	});

	it("leaves shelves out for a provider that feeds none", () => {
		expect(removeKeyDescription("Example", false)).toBe(
			"Example metadata lookups stop. Nothing else in your library changes.",
		);
	});
});

describe("ServerProviderKey", () => {
	it("offers Remove key… as a danger button that opens a dialog, first and apart from Test", () => {
		const remove = vi.fn();
		const html = renderToStaticMarkup(
			createElement(ServerProviderKey, {
				id: "hardcover",
				controller: controller({ remove }),
			}),
		);
		expect(html).toContain("Remove key…");
		expect(html).not.toMatch(/>Remove</);
		const removeAt = html.indexOf("Remove key…");
		expect(removeAt).toBeLessThan(html.indexOf("Replace key"));
		expect(html.indexOf("Replace key")).toBeLessThan(html.indexOf("Test"));
		const removeButton = html.slice(
			html.lastIndexOf("<button", removeAt),
			removeAt,
		);
		expect(removeButton).toMatch(/class="[^"]*danger/);
		expect(remove).not.toHaveBeenCalled();
	});
});
