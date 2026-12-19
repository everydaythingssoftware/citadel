export const HardcoverGlyph = ({
	size = 12,
	label = "Hardcover",
}: {
	size?: number;
	label?: string;
}) => (
	<svg
		width={size}
		height={size}
		viewBox="0 0 16 16"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.3"
		strokeLinejoin="round"
		role="img"
		aria-label={label}
	>
		<path d="M8 1.5 13.5 5v6L8 14.5 2.5 11V5L8 1.5Z" />
		<path d="M5.2 6.1 8 4.1l2.8 2M8 4.1v7.2" strokeLinecap="round" />
	</svg>
);
