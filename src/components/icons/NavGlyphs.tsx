import type { ReactNode } from "react";
import type { GoDestination } from "@/bindings";

/**
 * The Windows navigation pane's row glyphs, drawn on Fluent's 16px grid with
 * a 1.1px stroke. The Mac sidebar has none (DESIGN.md).
 */
const Glyph = ({ children }: { children: ReactNode }) => (
	<svg
		width="16"
		height="16"
		viewBox="0 0 16 16"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.1"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		{children}
	</svg>
);

export const NAV_GLYPHS: Record<GoDestination, ReactNode> = {
	allBooks: (
		<Glyph>
			<path d="M3 2.5h2.5v11H3zM6.5 2.5H9v11H6.5zM10.2 3.1l2.3-.6 2.1 10.4-2.3.6z" />
		</Glyph>
	),
	authors: (
		<Glyph>
			<circle cx="8" cy="5.5" r="2.75" />
			<path d="M2.75 13.5c.6-2.6 2.7-4 5.25-4s4.65 1.4 5.25 4" />
		</Glyph>
	),
	series: (
		<Glyph>
			<path d="M2.5 5.5h11v8h-11zM4 3.5h8M5.5 1.75h5" />
		</Glyph>
	),
	tags: (
		<Glyph>
			<path d="M2.5 2.5h5l6 6-5 5-6-6z" />
			<circle cx="5.25" cy="5.25" r="0.9" />
		</Glyph>
	),
	publishers: (
		<Glyph>
			<path d="M2.5 13.5h11M3.5 13.5V6.5L8 3l4.5 3.5v7M6 13.5v-4h4v4" />
		</Glyph>
	),
};

export const ShelfNavGlyph = () => (
	<Glyph>
		<path d="M4 2.5h8v11l-4-2.75-4 2.75z" />
	</Glyph>
);
