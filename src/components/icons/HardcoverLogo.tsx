import logoUrl from "@/assets/hardcover/logo.svg";

export const HardcoverLogo = ({
	size = 12,
	className,
}: {
	size?: number;
	className?: string;
}) => (
	<img
		src={logoUrl}
		width={size}
		height={size}
		alt="Hardcover"
		className={className}
		draggable={false}
	/>
);
