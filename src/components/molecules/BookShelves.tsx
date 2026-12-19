import type { BookShelfPlacement } from "@/bindings";
import { shelfPath } from "@/lib/navigation/shelf-routes";
import pill from "./Pill.module.css";
import styles from "./BookShelves.module.css";

/** The book drawer's "On shelves" list: each shelf holding the book. */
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
					<li key={placement.shelfId} className={pill.item}>
						<a
							href={shelfPath(placement.shelfId)}
							className={pill.pill}
							title={placement.shelfName}
							onClick={(event) => {
								event.preventDefault();
								onOpenShelf(placement.shelfId);
							}}
						>
							<span className={pill.label}>{placement.shelfName}</span>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
};
