import styles from "./BookPageHeading.module.css";

interface BookPageHeadingProps {
	/** The subject's or shelf's name; null while it isn't known yet. */
	name: string | null;
}

/**
 * The name of the author, series, tag, publisher or shelf a book page is
 * about, on one line above the scope bar. Keeps its line while the name
 * loads, so the page doesn't shift when it arrives.
 */
export const BookPageHeading = ({ name }: BookPageHeadingProps) => (
	<div className={styles.root}>
		<h1 className={styles.name} title={name ?? undefined}>
			{name ?? "\u00a0"}
		</h1>
	</div>
);
