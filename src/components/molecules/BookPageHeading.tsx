import { Link } from "@tanstack/react-router";
import type { MouseEventHandler, ReactNode } from "react";
import type { PlaceSection } from "@/lib/sidebar-navigation";
import styles from "./BookPageHeading.module.css";

interface BookPageHeadingProps {
	/** The subject's or shelf's name; null while it isn't known yet. */
	name: string | null;
	/**
	 * The list the page sits under, as a link above the name ("Authors ›"):
	 * the way up when the sidebar is hidden. A shelf's page has none, and
	 * its name sits that much higher.
	 */
	section: PlaceSection | null;
	/**
	 * The section link's click: going back to the list's history entry when
	 * the list is behind the page, so it returns where it was left.
	 */
	onSectionClick?: MouseEventHandler<HTMLAnchorElement>;
	/** Right after the name and kept with it: a changed shelf's "Edited". */
	mark?: ReactNode;
}

/**
 * The heading of a book page about an author, series, tag, publisher or
 * shelf: the name in the serif, over the scope bar. A long name wraps to
 * two balanced lines and then ends in an ellipsis. The name's line is kept
 * while it loads, so the page doesn't shift when it arrives.
 */
export const BookPageHeading = ({
	name,
	section,
	onSectionClick,
	mark,
}: BookPageHeadingProps) => (
	<div className={styles.root}>
		{section !== null && (
			<div className={styles.section}>
				<Link
					{...section.link}
					className={styles.sectionLink}
					onClick={onSectionClick}
				>
					<span className={styles.sectionLabel}>{section.label}</span>
					<svg
						width="9"
						height="9"
						viewBox="0 0 10 10"
						fill="none"
						aria-hidden="true"
					>
						<path
							d="m3.5 1.5 3.5 3.5-3.5 3.5"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
				</Link>
			</div>
		)}
		<div className={styles.nameRow}>
			<h1 className={styles.name} title={name ?? undefined}>
				{name ?? "\u00a0"}
			</h1>
			{mark}
		</div>
	</div>
);
