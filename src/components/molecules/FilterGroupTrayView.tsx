import { Fragment, type ReactNode, type Ref } from "react";
import { F7Ellipsis } from "@/components/icons/F7Ellipsis";
import { PullDownButton } from "@/components/ui";
import type { ContextMenuEntry } from "@/lib/context-menu";
import type { FilterMatch } from "@/lib/filter-expression";
import { matchWord } from "@/lib/filter-groups";
import styles from "./FilterGroupTray.module.css";

/** The joining word between conditions: click to flip all/any. */
export const FilterJoinWord = ({
	match,
	onChange,
}: {
	match: FilterMatch;
	onChange: (match: FilterMatch) => void;
}) => {
	const word = matchWord(match);
	const next: FilterMatch = match === "all" ? "any" : "all";
	const label = `Switch to ${matchWord(next)}`;
	return (
		<button
			type="button"
			className={styles.joinWord}
			aria-label={label}
			onClick={() => onChange(next)}
		>
			{word}
		</button>
	);
};

const PlusGlyph = () => (
	<svg
		width="11"
		height="11"
		viewBox="0 0 12 12"
		fill="none"
		aria-hidden="true"
		className={styles.plusGlyph}
	>
		<path
			d="M6 2v8M2 6h8"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
		/>
	</svg>
);

const CheckGlyph = () => (
	<svg
		width="11"
		height="11"
		viewBox="0 0 12 12"
		fill="none"
		aria-hidden="true"
		className={styles.plusGlyph}
	>
		<path
			d="M2.4 6.2 4.8 8.6 9.6 3.4"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const GroupActionsMenu = ({
	group,
	onOpenMenuForGroup,
	onMatchChange,
	onUngroup,
	onRemoveGroup,
}: {
	group: { match: FilterMatch };
	onOpenMenuForGroup: () => void;
	onMatchChange: (match: FilterMatch) => void;
	onUngroup: () => void;
	onRemoveGroup: () => void;
}) => (
	<PullDownButton
		bare
		chevron={false}
		className={styles.actionsButton}
		label={<F7Ellipsis aria-hidden="true" width={14} height={14} />}
		accessibleLabel="Group actions"
		tooltip="Group actions"
		menuLabel="Group actions"
		items={(): ContextMenuEntry[] => [
			{
				id: "add",
				label: "Add filter to group",
				onSelect: onOpenMenuForGroup,
			},
			{
				id: "match",
				label:
					group.match === "all" ? "Match Any in Group" : "Match All in Group",
				onSelect: () => onMatchChange(group.match === "all" ? "any" : "all"),
			},
			{ type: "separator", id: "separator" },
			{
				id: "ungroup",
				label: "Ungroup",
				onSelect: onUngroup,
			},
			{
				id: "remove",
				label: "Remove Group",
				onSelect: onRemoveGroup,
			},
		]}
	/>
);

export interface TrayChipSlot {
	key: string;
	content: ReactNode;
}

export interface FilterGroupTrayViewProps {
	group: { match: FilterMatch };
	/** Chips already wired, in order. */
	chips: readonly TrayChipSlot[];
	/** An inset card, for the phone's filter sheet. */
	card?: boolean;
	/** The group being edited: its Add filter shows as pressed. */
	active?: boolean;
	trayRef?: Ref<HTMLDivElement>;
	onToggleAddFilter: () => void;
	onOpenMenuForGroup: () => void;
	onMatchChange: (match: FilterMatch) => void;
	onUngroup: () => void;
	onRemoveGroup: () => void;
}

/**
 * A filter group drawn as an outlined tray: its chips separated by "and" /
 * "or" joining words, with the group's actions behind a subtle ••• control.
 * On a phone's sheet it is an inset card with an Add filter to group row.
 */
export const FilterGroupTrayView = ({
	group,
	chips,
	card = false,
	active = false,
	trayRef,
	onToggleAddFilter,
	onOpenMenuForGroup,
	onMatchChange,
	onUngroup,
	onRemoveGroup,
}: FilterGroupTrayViewProps) => {
	const chipsNode = chips.map((entry, index) =>
		index > 0 ? (
			<span key={entry.key} className={styles.joinedChip}>
				<FilterJoinWord match={group.match} onChange={onMatchChange} />
				{entry.content}
			</span>
		) : (
			<Fragment key={entry.key}>{entry.content}</Fragment>
		),
	);
	const empty = chips.length === 0;
	const addButton = (
		<button
			type="button"
			className={card ? styles.addRow : styles.emptyAdd}
			aria-pressed={active}
			data-active={active || undefined}
			onClick={onToggleAddFilter}
		>
			{active ? <CheckGlyph /> : <PlusGlyph />}
			{card ? "Add filter to group" : "Add filter"}
		</button>
	);
	const actionsMenu = (
		<GroupActionsMenu
			group={group}
			onOpenMenuForGroup={onOpenMenuForGroup}
			onMatchChange={onMatchChange}
			onUngroup={onUngroup}
			onRemoveGroup={onRemoveGroup}
		/>
	);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of filter chips, not a form's fieldset.
		<div
			ref={trayRef}
			role="group"
			aria-label="Filter group"
			className={styles.tray}
			data-empty={empty || undefined}
			data-card={card || undefined}
		>
			{!card ? (
				<>
					<div className={styles.body}>
						{chipsNode}
						{empty && addButton}
					</div>
					{actionsMenu}
				</>
			) : (
				<>
					{!empty && <div className={styles.body}>{chipsNode}</div>}
					<div className={styles.cardActions} data-empty={empty || undefined}>
						{addButton}
						{actionsMenu}
					</div>
				</>
			)}
		</div>
	);
};

/** A top-level chip bar item: optional joining word, then its chip or tray. */
export const FilterExpressionRow = ({
	match,
	showJoin,
	onMatchChange,
	children,
}: {
	match: FilterMatch;
	showJoin: boolean;
	onMatchChange: (match: FilterMatch) => void;
	children: ReactNode;
}) => (
	<span className={styles.topItem}>
		{showJoin && <FilterJoinWord match={match} onChange={onMatchChange} />}
		{children}
	</span>
);
