import type { SVGProps } from "react";

/** Grid view: four rounded squares, apart. */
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
		<rect x="6" y="6" width="18.5" height="18.5" rx="7" />
		<rect x="31.5" y="6" width="18.5" height="18.5" rx="7" />
		<rect x="6" y="31.5" width="18.5" height="18.5" rx="7" />
		<rect x="31.5" y="31.5" width="18.5" height="18.5" rx="7" />
	</svg>
);

/** List view: three pill-ended bars, apart. */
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
		<rect x="6" y="6" width="44" height="10" rx="6.5" />
		<rect x="6" y="23" width="44" height="10" rx="6.5" />
		<rect x="6" y="40" width="44" height="10" rx="6.5" />
	</svg>
);
