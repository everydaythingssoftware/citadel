import clsx from "clsx";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { type ComboOption, comboMatches } from "@/lib/combo-options";
import styles from "./ComboBox.module.css";

export type { ComboOption };

export interface ComboBoxProps {
	value: string;
	options: readonly ComboOption[];
	onChange: (value: string) => void;
	"aria-label": string;
	placeholder?: string;
	className?: string;
}

/** How many rows the list shows before it scrolls. */
const VISIBLE_ROWS = 8;

/**
 * A pop-up menu you can type into, for a long list (languages): the field
 * shows the choice; typing narrows the list, the arrows move through it,
 * Return takes the highlighted option and Escape puts the choice back. The
 * list hangs off the field, so it scrolls with a sheet and works by touch.
 */
export const ComboBox = ({
	value,
	options,
	onChange,
	"aria-label": ariaLabel,
	placeholder,
	className,
}: ComboBoxProps) => {
	const listId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const [typed, setTyped] = useState<string | null>(null);
	const [open, setOpen] = useState(false);
	const [highlight, setHighlight] = useState(0);
	const [above, setAbove] = useState(false);
	const chosen = options.find((option) => option.value === value);
	const matches = comboMatches(options, typed ?? "");
	const shown = open && matches.length > 0;

	// Opens with the choice ticked and in view, nothing lit until the keys
	// or the pointer move, as a menu does.
	const chosenIndex = Math.max(
		0,
		matches.findIndex((option) => option.value === value),
	);
	const openList = () => {
		setOpen(true);
		setHighlight(-1);
	};
	const close = () => {
		setOpen(false);
		setTyped(null);
	};
	const choose = (option: ComboOption | undefined) => {
		if (option !== undefined) onChange(option.value);
		close();
	};

	// Below the field unless the sheet has more room above it.
	useLayoutEffect(() => {
		if (!shown) return;
		const field = inputRef.current;
		const list = listRef.current;
		if (field === null || list === null) return;
		let clip: HTMLElement | null = field.parentElement;
		while (
			clip !== null &&
			!/(auto|scroll|hidden)/.test(getComputedStyle(clip).overflowY)
		)
			clip = clip.parentElement;
		const bounds = clip?.getBoundingClientRect() ?? {
			top: 0,
			bottom: window.innerHeight,
		};
		const box = field.getBoundingClientRect();
		const below = bounds.bottom - box.bottom;
		setAbove(below < list.offsetHeight + 8 && box.top - bounds.top > below);
	}, [shown]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: the highlight moving scrolls it into view
	useLayoutEffect(() => {
		if (!shown) return;
		listRef.current
			?.querySelector("[data-highlighted], [aria-selected='true']")
			?.scrollIntoView({ block: "nearest" });
	}, [shown, highlight]);

	return (
		<div className={clsx(styles.combo, className)}>
			<input
				ref={inputRef}
				type="text"
				role="combobox"
				aria-label={ariaLabel}
				aria-expanded={shown}
				aria-controls={listId}
				aria-autocomplete="list"
				aria-activedescendant={
					shown && highlight >= 0 ? `${listId}-${highlight}` : undefined
				}
				className={styles.input}
				placeholder={placeholder}
				value={typed ?? chosen?.label ?? ""}
				autoComplete="off"
				spellCheck={false}
				onFocus={(event) => event.currentTarget.select()}
				onClick={() => {
					if (!open) openList();
				}}
				onChange={(event) => {
					const next = event.currentTarget.value;
					setTyped(next);
					setOpen(true);
					// What was typed for, not the pinned choices above it.
					const found = comboMatches(options, next).findIndex(
						(option) => !option.pinned,
					);
					setHighlight(next.trim() === "" || found < 0 ? 0 : found);
				}}
				onBlur={close}
				onKeyDown={(event) => {
					switch (event.key) {
						case "ArrowDown":
							event.preventDefault();
							if (!shown) openList();
							else
								setHighlight(
									highlight < 0
										? chosenIndex
										: Math.min(highlight + 1, matches.length - 1),
								);
							return;
						case "ArrowUp":
							event.preventDefault();
							if (!shown) openList();
							else
								setHighlight(
									highlight < 0 ? chosenIndex : Math.max(highlight - 1, 0),
								);
							return;
						case "Enter":
							if (!shown) return;
							event.preventDefault();
							choose(highlight < 0 ? undefined : matches[highlight]);
							return;
						case "Escape":
							if (!shown && typed === null) return;
							// The list closes; the sheet stays open.
							event.preventDefault();
							event.stopPropagation();
							close();
							return;
					}
				}}
			/>
			<span className={styles.chevron} aria-hidden="true">
				<svg
					width="9"
					height="9"
					viewBox="0 0 10 10"
					fill="none"
					aria-hidden="true"
				>
					<path
						d="M2 3.8 5 6.8l3-3"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</span>
			{shown && (
				<div
					ref={listRef}
					id={listId}
					role="listbox"
					aria-label={ariaLabel}
					className={styles.list}
					data-above={above || undefined}
					style={{ "--combo-rows": VISIBLE_ROWS } as React.CSSProperties}
				>
					{matches.map((option, index) => (
						// biome-ignore lint/a11y/useFocusableInteractive: the field keeps focus (aria-activedescendant).
						// biome-ignore lint/a11y/useKeyWithClickEvents: the field takes the keys.
						<div
							key={option.value}
							id={`${listId}-${index}`}
							role="option"
							aria-selected={option.value === value}
							className={styles.option}
							data-highlighted={index === highlight || undefined}
							data-pinned={option.pinned || undefined}
							onMouseDown={(event) => event.preventDefault()}
							onMouseMove={() => setHighlight(index)}
							onClick={() => choose(option)}
						>
							<span className={styles.check} aria-hidden="true">
								{option.value === value ? "✓" : ""}
							</span>
							{option.label}
						</div>
					))}
				</div>
			)}
		</div>
	);
};
