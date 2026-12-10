import clsx from "clsx";
import type { ReactNode } from "react";
import { useAddBook } from "@/lib/hooks/use-add-book";
import styles from "./AddBook.module.css";

interface AddBookButtonProps {
	/** The frame's item style: a toolbar item on the Mac, a command on Windows. */
	className?: string;
	/** The frame's plus: Fluent's on Windows. */
	glyph?: ReactNode;
}

const MacPlus = () => (
	<svg
		className={styles.glyph}
		width="13"
		height="13"
		viewBox="0 0 15 15"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="M7.5 2v11M2 7.5h11"
			stroke="currentColor"
			strokeWidth="1.4"
			strokeLinecap="round"
		/>
	</svg>
);

export const AddBookButton = ({
	className,
	glyph = <MacPlus />,
}: AddBookButtonProps) => {
	const { startAddBook, canAddBook } = useAddBook();

	if (!canAddBook) {
		return null;
	}

	return (
		<button
			type="button"
			className={clsx(styles.addBook, className)}
			onClick={startAddBook}
		>
			{glyph}
			Add book…
		</button>
	);
};
