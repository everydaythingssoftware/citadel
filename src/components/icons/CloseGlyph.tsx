import type { SVGProps } from "react";

/** ×: closes a bar or clears a filter. */
export const CloseGlyph = ({
	strokeWidth = 2,
	...props
}: SVGProps<SVGSVGElement>) => (
	<svg
		width="10"
		height="10"
		viewBox="0 0 10 10"
		fill="none"
		aria-hidden="true"
		style={{ display: "block" }}
		{...props}
	>
		<path
			d="m1.5 1.5 7 7m0-7-7 7"
			stroke="currentColor"
			strokeWidth={strokeWidth}
			strokeLinecap="round"
		/>
	</svg>
);
