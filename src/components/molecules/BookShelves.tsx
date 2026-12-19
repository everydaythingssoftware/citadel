import type { BookShelfPlacement } from "@/bindings";
import { HardcoverLogo } from "@/components/icons/HardcoverLogo";
import { shelfPath } from "@/lib/navigation/shelf-routes";
import { feedNameFromId } from "@/lib/shelf-sources";
import styles from "./BookShelves.module.css";

/**
 * The book drawer's "On shelves" list: each shelf holding the book, and when
 * a source feed matched it, "from Hardcover Want to read ↗" linking the feed
 * entry on the source.
 */
export const BookShelves = ({
	placements,
	onOpenShelf,
}: {
	placements: readonly BookShelfPlacement[];
	onOpenShelf: (shelfId: string) => void;
}) => {
	if (placements.length === 0) return null;
	return (
		<section className={styles.section}>
			<h3 className={styles.title}>On shelves</h3>
			<ul className={styles.list} aria-label="On shelves">
				{placements.map((placement) => (
					<li key={placement.shelfId} className={styles.item}>
						<a
							href={shelfPath(placement.shelfId)}
							className={styles.shelfLink}
							onClick={(event) => {
								event.preventDefault();
								onOpenShelf(placement.shelfId);
							}}
						>
							{placement.shelfName}
						</a>
						{placement.source !== null && (
							<span className={styles.sourceText}>
								{", from "}
								{placement.source.source === "hardcover" && (
									<HardcoverLogo size={12} className={styles.logo} />
								)}
								{placement.source.entryWebUrl !== null ? (
									<a
										href={placement.source.entryWebUrl}
										target="_blank"
										rel="noopener noreferrer"
										className={styles.sourceLink}
									>
										{feedNameFromId(
											placement.source.feedId,
											placement.source.feedName,
										)}
										<span className={styles.arrow} aria-hidden="true">
											↗
										</span>
										<span className={styles.visuallyHidden}>
											{" "}
											(opens in browser)
										</span>
									</a>
								) : (
									feedNameFromId(
										placement.source.feedId,
										placement.source.feedName,
									)
								)}
							</span>
						)}
					</li>
				))}
			</ul>
		</section>
	);
};
