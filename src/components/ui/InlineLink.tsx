import clsx from "clsx";
import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { usePlatform } from "@/lib/platform/context";
import styles from "./InlineLink.module.css";

export interface InlineLinkProps
	extends AnchorHTMLAttributes<HTMLAnchorElement> {
	href: string;
	/** Opens in the user's browser and carries a ↗ to say so. */
	isExternal?: boolean;
	/**
	 * A whole row or block that opens a link without looking like one: no
	 * link colour and no ↗; the caller styles it. Screen readers still hear
	 * "(opens in browser)".
	 */
	bare?: boolean;
}

/** A link inside running text. */
export const InlineLink = ({
	href,
	isExternal = false,
	bare = false,
	className,
	children,
	onClick,
	...rest
}: InlineLinkProps) => {
	const platform = usePlatform();
	const openExternally = (event: MouseEvent<HTMLAnchorElement>) => {
		onClick?.(event);
		if (event.defaultPrevented) return;
		event.preventDefault();
		void platform.fileOpener.openPath(href);
	};

	return (
		<a
			href={href}
			className={clsx(!bare && styles.link, className)}
			{...(isExternal
				? {
						target: "_blank",
						rel: "noopener noreferrer",
						onClick: openExternally,
					}
				: { onClick })}
			{...rest}
		>
			{children}
			{isExternal && !bare && (
				<span className={styles.externalGlyph} aria-hidden="true">
					↗
				</span>
			)}
			{isExternal && (
				<span className={styles.visuallyHidden}> (opens in browser)</span>
			)}
		</a>
	);
};
