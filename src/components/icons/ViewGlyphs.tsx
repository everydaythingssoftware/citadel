import type { SVGProps } from "react";

/** Grid view: four squares, apart. */
export const GridViewGlyph = (props: SVGProps<SVGSVGElement>) => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		width="1em"
		height="1em"
		viewBox="0 0 56 56"
		fill="currentColor"
		aria-hidden="true"
		{...props}
	>
		<rect x="6" y="6" width="18" height="18" rx="4" />
		<rect x="32" y="6" width="18" height="18" rx="4" />
		<rect x="6" y="32" width="18" height="18" rx="4" />
		<rect x="32" y="32" width="18" height="18" rx="4" />
	</svg>
);

/** List view: three bars, apart. */
export const ListViewGlyph = (props: SVGProps<SVGSVGElement>) => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		width="1em"
		height="1em"
		viewBox="0 0 56 56"
		fill="currentColor"
		aria-hidden="true"
		{...props}
	>
		<rect x="6" y="6" width="44" height="10" rx="4" />
		<rect x="6" y="23" width="44" height="10" rx="4" />
		<rect x="6" y="40" width="44" height="10" rx="4" />
	</svg>
);
