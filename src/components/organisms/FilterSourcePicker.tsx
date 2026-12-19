import {
	type KeyboardEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type {
	Feed,
	SourceConnection,
	SourceId,
	ShelfSourceStatus,
} from "@/bindings";
import { HardcoverGlyph } from "@/components/icons/HardcoverGlyph";
import {
	orderedFeeds,
	sourceDisplayName,
	type ShelfSourceDraft,
} from "@/lib/shelf-sources";
import styles from "./FilterMenu.module.css";

export interface FilterSourceMenuModel {
	shelfId: string;
	added: readonly ShelfSourceDraft[];
	hasKey: boolean;
	connections: readonly SourceConnection[];
	connectionsLoading: boolean;
	connectionsError: string | null;
	feedsBySource: Readonly<Record<string, readonly Feed[]>>;
	feedsLoading: string | null;
	feedsError: string | null;
	/** Server source statuses, not used by the picker itself. */
	shelfSources?: readonly ShelfSourceStatus[];
	loadConnections: (force?: boolean) => void;
	loadFeeds: (source: SourceId, force?: boolean) => void;
	onAddFeed: (connection: SourceConnection, feed: Feed) => void;
	onConnect: () => void;
}

interface Row {
	key: string;
	label: string;
	description?: string;
	onSelect: () => void;
	checked?: boolean;
	icon?: boolean;
}

export const FilterSourcePicker = ({
	menu,
	onBack,
	onClose,
	initialSelected = null,
}: {
	menu: FilterSourceMenuModel;
	onBack: () => void;
	onClose: () => void;
	initialSelected?: SourceConnection | null;
}) => {
	const [selected, setSelected] = useState<SourceConnection | null>(
		initialSelected,
	);
	const [highlighted, setHighlighted] = useState(0);
	const containerRef = useRef<HTMLDivElement>(null);
	const { loadConnections } = menu;

	useEffect(() => {
		loadConnections(true);
	}, [loadConnections]);

	const feedsSource = selected === null ? null : selected.source;
	const feedsLoading =
		feedsSource !== null && menu.feedsLoading === feedsSource;
	const feeds = useMemo(
		() =>
			feedsSource === null
				? []
				: orderedFeeds(menu.feedsBySource[feedsSource] ?? []),
		[feedsSource, menu.feedsBySource],
	);
	const usable = menu.connections.filter(
		(connection) => !connection.needsReentry,
	);
	const rows: Row[] = useMemo(() => {
		if (selected !== null) {
			return feeds.map((feed) => {
				const checked = menu.added.some(
					(item) => item.source === selected.source && item.feedId === feed.id,
				);
				return {
					key: `${selected.source}:${feed.id}`,
					label: feed.name,
					checked,
					onSelect: () => {
						menu.onAddFeed(selected, feed);
						onClose();
					},
				};
			});
		}
		if (menu.connectionsLoading) return [];
		if (usable.length === 0) {
			return [
				{
					key: "connect-hardcover",
					label: "Connect Hardcover…",
					onSelect: () => {
						onClose();
						menu.onConnect();
					},
				},
			];
		}
		return usable.map((connection) => ({
			key: connection.source,
			label: connection.displayName,
			description: connection.accountName
				? `@${connection.accountName.replace(/^@/, "")}`
				: undefined,
			icon: connection.source === "hardcover",
			onSelect: () => {
				setSelected(connection);
				setHighlighted(0);
				menu.loadFeeds(connection.source, true);
			},
		}));
	}, [selected, feeds, usable, menu, onClose]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: refocus on each stage and list size change
	useEffect(() => {
		setHighlighted((index) =>
			rows.length === 0 ? 0 : Math.min(index, rows.length - 1),
		);
		containerRef.current?.focus();
	}, [selected, rows.length]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: reset when the stage changes
	useEffect(() => {
		setHighlighted(0);
	}, [selected, feeds.length]);

	const activate = (row: Row | undefined) => {
		row?.onSelect();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			if (selected !== null) {
				setSelected(null);
				setHighlighted(0);
			} else {
				onBack();
			}
			return;
		}
		if (event.key === "Backspace" && selected !== null) {
			event.preventDefault();
			setSelected(null);
			setHighlighted(0);
			return;
		}
		if (rows.length === 0) return;
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setHighlighted((index) => (index + 1) % rows.length);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			setHighlighted((index) => (index - 1 + rows.length) % rows.length);
		} else if (event.key === "Enter") {
			event.preventDefault();
			activate(rows[highlighted]);
		}
	};

	const loading = selected === null ? menu.connectionsLoading : feedsLoading;
	const error = selected === null ? menu.connectionsError : menu.feedsError;
	const loadingText =
		selected === null ? "Loading connections…" : "Loading feeds…";

	return (
		<div
			ref={containerRef}
			className={styles.menu}
			tabIndex={-1}
			role="dialog"
			aria-label={selected === null ? "Add source" : selected.displayName}
			onKeyDown={onKeyDown}
		>
			<button
				type="button"
				className={styles.back}
				onClick={() => {
					if (selected !== null) {
						setSelected(null);
						setHighlighted(0);
					} else {
						onBack();
					}
				}}
			>
				<BackChevron />
				{selected === null
					? "Filter"
					: `Add source from ${selected.displayName}`}
			</button>
			{error !== null ? (
				<div className={styles.empty} role="alert">
					{error}{" "}
					<button
						type="button"
						className={styles.clearGroup}
						onClick={() => {
							if (selected === null) menu.loadConnections(true);
							else menu.loadFeeds(selected.source, true);
						}}
					>
						Retry
					</button>
				</div>
			) : loading ? (
				<div
					className={styles.empty}
					role="status"
					aria-busy="true"
					aria-label={loadingText}
				>
					{loadingText}
				</div>
			) : rows.length === 0 ? (
				<div className={styles.empty}>
					{selected === null
						? "No sources connected"
						: "This connection has no feeds"}
				</div>
			) : (
				<div
					role="listbox"
					aria-label={selected === null ? "Connections" : "Feeds"}
					className={styles.rows}
				>
					{rows.map((row, index) => (
						// biome-ignore lint/a11y/useKeyWithClickEvents: the listbox container handles arrow and Enter keys.
						<div
							key={row.key}
							role="option"
							aria-selected={index === highlighted}
							aria-checked={row.checked === true ? true : undefined}
							tabIndex={-1}
							className={styles.menuRow}
							data-highlighted={index === highlighted || undefined}
							onMouseMove={() => {
								if (highlighted !== index) setHighlighted(index);
							}}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => activate(row)}
						>
							<span className={styles.groupRowText}>
								<span className={styles.rowLabel}>
									{row.icon && (
										<span
											style={{
												display: "inline-flex",
												marginRight: 6,
												verticalAlign: "-2px",
											}}
										>
											<HardcoverGlyph
												size={12}
												label={sourceDisplayName(row.key)}
											/>
										</span>
									)}
									{row.label}
								</span>
								{row.description !== undefined && (
									<span className={styles.rowDescription}>
										{row.description}
									</span>
								)}
							</span>
							{row.checked && <CheckGlyph />}
						</div>
					))}
				</div>
			)}
		</div>
	);
};

const CheckGlyph = () => (
	<svg
		className={styles.rowTick}
		width="12"
		height="12"
		viewBox="0 0 10 10"
		fill="none"
		aria-hidden="true"
	>
		<path
			d="M1.8 5.2L4 7.4L8.2 2.6"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);

const BackChevron = () => (
	<svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
		<path
			d="M6.5 1.5 3 5l3.5 3.5"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
