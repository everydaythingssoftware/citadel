import clsx from "clsx";
import { forwardRef } from "react";
import styles from "./SearchField.module.css";

/**
 * A scoped-filter token rendered inside the field, macOS token-field style
 * (Finder/Mail). Tokens sit between the magnifier and the text input. With
 * two or more, they wrap onto further lines when the field runs out of
 * width; a label too long for the field is cut short with an ellipsis.
 */
export interface SearchFieldToken {
	/** Tells apart tokens that share a label; the label stands in for it. */
	id?: string;
	label: string;
	/**
	 * Removes the token. A token without it is fixed: it has no remove
	 * button and Backspace passes over it.
	 */
	onRemove?: () => void;
	/** Optional hover explanation for the token. */
	title?: string;
}

export type SearchFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
	tokens?: SearchFieldToken[];
};

export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(
	({ className, tokens, onKeyDown, ...rest }, ref) => (
		<span
			className={clsx(styles.wrapper, className)}
			data-tokens={
				tokens !== undefined && tokens.length > 1 ? "many" : undefined
			}
		>
			<svg
				className={styles.magnifier}
				width="12"
				height="12"
				viewBox="0 0 15 15"
				fill="none"
				aria-hidden="true"
			>
				<circle
					cx="6.5"
					cy="6.5"
					r="4.5"
					stroke="currentColor"
					strokeWidth="1.4"
				/>
				<path
					d="M10 10l3.5 3.5"
					stroke="currentColor"
					strokeWidth="1.4"
					strokeLinecap="round"
				/>
			</svg>
			{tokens?.map((token) => (
				<span
					key={token.id ?? token.label}
					className={clsx(
						styles.token,
						token.onRemove === undefined && styles.tokenFixed,
					)}
					title={token.title}
				>
					<span className={styles.tokenLabel}>{token.label}</span>
					{token.onRemove !== undefined && (
						<button
							type="button"
							aria-label={`Remove filter ${token.label}`}
							className={styles.tokenRemove}
							onClick={token.onRemove}
						>
							<svg
								width="7"
								height="7"
								viewBox="0 0 9 9"
								fill="none"
								aria-hidden="true"
							>
								<path
									d="M1.5 1.5l6 6M7.5 1.5l-6 6"
									stroke="currentColor"
									strokeWidth="1.6"
									strokeLinecap="round"
								/>
							</svg>
						</button>
					)}
				</span>
			))}
			<input
				ref={ref}
				type="search"
				className={styles.input}
				onKeyDown={(event) => {
					// Backspace in an empty input removes the last token that can
					// be removed, like a native NSTokenField.
					if (event.key === "Backspace" && event.currentTarget.value === "") {
						[...(tokens ?? [])]
							.reverse()
							.find((token) => token.onRemove !== undefined)
							?.onRemove?.();
					}
					onKeyDown?.(event);
				}}
				{...rest}
			/>
		</span>
	),
);

SearchField.displayName = "SearchField";
