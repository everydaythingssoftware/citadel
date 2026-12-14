import { describe, expect, it } from "vitest";
import { lastRemovableToken } from "./search-field-tokens";

interface Token {
	label: string;
	onRemove?: () => void;
}

const remove = () => {};

describe("lastRemovableToken", () => {
	it("is the last token when it can be removed", () => {
		const tokens = [
			{ label: "Tag: Dragons", onRemove: remove },
			{ label: "Author: Le Guin", onRemove: remove },
		];
		expect(lastRemovableToken(tokens)).toBe(tokens[1]);
	});

	it("skips fixed tokens after the last removable one", () => {
		const tokens: Token[] = [
			{ label: "Tag: Dragons", onRemove: remove },
			{ label: "Series: Earthsea" },
		];
		expect(lastRemovableToken(tokens)).toBe(tokens[0]);
	});

	it("finds a removable token behind fixed ones", () => {
		const tokens: Token[] = [
			{ label: "Series: Earthsea" },
			{ label: "Tag: Dragons", onRemove: remove },
		];
		expect(lastRemovableToken(tokens)).toBe(tokens[1]);
	});

	it("removes nothing when every token is fixed, or there are none", () => {
		const fixed: Token[] = [{ label: "Series: Earthsea" }, { label: "Tag" }];
		expect(lastRemovableToken(fixed)).toBeUndefined();
		expect(lastRemovableToken<Token>([])).toBeUndefined();
	});
});
