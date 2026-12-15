import type { FacetAuthor } from "@/bindings";
import { PlaceLink } from "@/components/atoms/PlaceLink";
import styles from "./SeriesByline.module.css";

/**
 * Who wrote a series with more than one author: "by A and B", each a link
 * under the series' name.
 */
export const SeriesByline = ({ authors }: { authors: FacetAuthor[] }) => (
	<span className={styles.byline}>
		by{" "}
		{authors.slice(0, 2).map((author, index) => (
			<span key={author.id}>
				{index > 0 && " and "}
				<PlaceLink place={{ kind: "author", id: author.id }}>
					{author.name}
				</PlaceLink>
			</span>
		))}
		{authors.length > 2 && " and others"}
	</span>
);
