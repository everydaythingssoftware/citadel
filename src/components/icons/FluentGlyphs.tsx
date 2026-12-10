/*
 * Fluent System Icons (MIT, Microsoft), at their native 20px: the filter
 * glyph on the Filter button.
 */

const FluentGlyph = ({ paths }: { paths: readonly string[] }) => (
	<svg
		width="20"
		height="20"
		viewBox="0 0 20 20"
		fill="currentColor"
		aria-hidden="true"
	>
		{paths.map((d) => (
			<path key={d} d={d} />
		))}
	</svg>
);

export const FluentFilter = () => (
	<FluentGlyph
		paths={[
			"M7.5 13h5a.5.5 0 0 1 .09 1H7.5a.5.5 0 0 1-.09-1zh5zm-2-4h9a.5.5 0 0 1 .09 1H5.5a.5.5 0 0 1-.09-1zh9zm-2-4h13a.5.5 0 0 1 .09 1H3.5a.5.5 0 0 1-.09-1zh13z",
		]}
	/>
);
