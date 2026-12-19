import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import type { ReactNode } from "react";
import type {
	SnapshotStatus,
	SourceId,
	UnmatchedSourceEntry,
} from "@/bindings";
import { HardcoverGlyph } from "@/components/icons/HardcoverGlyph";
import { InlineLink } from "@/components/ui";
import { formatCount } from "@/lib/book-count";
import {
	formatRelativeTime,
	sourceDisplayName,
	sourceFeedLabel,
} from "@/lib/shelf-sources";
import styles from "./SourceChip.module.css";

export interface SourcePopoverModel {
	source: SourceId;
	feedName: string;
	feedWebUrl: string | null;
	accountName: string | null;
	fetchedAt: number | null;
	/** Null while a newly added source waits for Save. */
	status: SnapshotStatus | null;
	errorMessage: string | null;
	unmatched: readonly UnmatchedSourceEntry[];
	refreshing: boolean;
	refreshError: string | null;
	/** Unix seconds, for the relative "updated" time. */
	now: number;
}

export interface SourcePopoverActions {
	onRefresh: () => void;
	onReplaceKey: () => void;
	onRemove: () => void;
}

export interface SourceChipViewProps {
	model: SourcePopoverModel;
	actions: SourcePopoverActions;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCloseAutoFocus?: (event: Event) => void;
	phone: boolean;
}

const unmatchedLabel = (count: number): string =>
	count === 1
		? "1 book isn't in this library"
		: `${formatCount(count)} books aren't in this library`;

export const SourcePopoverView = ({
	model,
	actions,
}: {
	model: SourcePopoverModel;
	actions: SourcePopoverActions;
}) => {
	const sourceName = sourceDisplayName(model.source);
	const failed =
		model.status === "stale" || model.status === "failed" ? model.status : null;
	const problem =
		failed === null
			? null
			: (model.errorMessage ??
				(failed === "stale"
					? "The API key stopped working."
					: "The last refresh failed."));
	const metaParts: { key: string; content: ReactNode }[] = [];
	if (model.status !== null) {
		if (model.accountName) {
			metaParts.push({
				key: "handle",
				content: <span>@{model.accountName.replace(/^@/, "")}</span>,
			});
		}
		metaParts.push({
			key: "updated",
			content: (
				<span>
					{model.fetchedAt === null
						? "not updated yet"
						: `updated ${formatRelativeTime(model.fetchedAt, model.now)}`}
				</span>
			),
		});
		metaParts.push({
			key: "refresh",
			content: (
				<button
					type="button"
					className={styles.metaButton}
					disabled={model.refreshing}
					onClick={actions.onRefresh}
				>
					{model.refreshing ? "Refreshing…" : "Refresh"}
				</button>
			),
		});
	}
	return (
		<>
			<div className={styles.header}>
				<strong className={styles.title}>
					<span className={styles.chipGlyph}>
						<HardcoverGlyph size={13} label={sourceName} />
					</span>
					<span className={styles.titleText}>
						{sourceFeedLabel(model.source, model.feedName)}
					</span>
				</strong>
				{model.feedWebUrl !== null && (
					<InlineLink
						href={model.feedWebUrl}
						isExternal
						className={styles.viewLink}
					>
						View on {sourceName}
					</InlineLink>
				)}
			</div>
			{model.status === null ? (
				<p className={styles.meta}>Not saved yet</p>
			) : (
				<p className={styles.meta}>
					{metaParts.map((part, index) => (
						<span key={part.key}>
							{index > 0 && (
								<span className={styles.metaDot} aria-hidden="true">
									{" · "}
								</span>
							)}
							{part.content}
						</span>
					))}
				</p>
			)}
			{problem !== null && (
				<div className={styles.problem}>
					<span className={styles.problemText}>{problem}</span>
					<button
						type="button"
						className={styles.replaceKey}
						onClick={actions.onReplaceKey}
					>
						Replace key…
					</button>
				</div>
			)}
			{model.refreshError !== null && (
				<p className={styles.refreshError} role="alert">
					{model.refreshError}
				</p>
			)}
			{model.status !== null && model.unmatched.length > 0 && (
				<>
					<div className={styles.listLabel}>
						{unmatchedLabel(model.unmatched.length)}
					</div>
					<ul className={styles.unmatched}>
						{model.unmatched.map((entry) => (
							<li key={entry.entryId} className={styles.unmatchedRow}>
								<span className={styles.unmatchedText}>
									{entry.title}
									{entry.authors.length > 0
										? ` — ${entry.authors.join(", ")}`
										: ""}
								</span>
								{entry.webUrl !== null && (
									<InlineLink
										href={entry.webUrl}
										isExternal
										className={styles.unmatchedLink}
										aria-label={`Open “${entry.title}” on ${sourceName}`}
									/>
								)}
							</li>
						))}
					</ul>
				</>
			)}
			<div className={styles.footer}>
				<button
					type="button"
					className={styles.removeSource}
					onClick={actions.onRemove}
				>
					Remove source
				</button>
			</div>
		</>
	);
};

export const SourceChipView = ({
	model,
	actions,
	open,
	onOpenChange,
	onCloseAutoFocus,
	phone,
}: SourceChipViewProps) => {
	const sourceName = sourceDisplayName(model.source);
	const label = sourceFeedLabel(model.source, model.feedName);
	const chip = (
		<button
			type="button"
			className={styles.chip}
			aria-haspopup="dialog"
			aria-label={`${label}: source details`}
			onClick={() => onOpenChange(!open)}
		>
			<span className={styles.chipGlyph}>
				<HardcoverGlyph size={12} label={sourceName} />
			</span>
			<span className={styles.chipLabel}>{label}</span>
		</button>
	);
	if (phone)
		return (
			<>
				{chip}
				<Dialog.Root open={open} onOpenChange={onOpenChange}>
					<Dialog.Portal>
						<Dialog.Overlay className={styles.scrim} />
						<Dialog.Content
							className={styles.sheet}
							onCloseAutoFocus={onCloseAutoFocus}
						>
							<div className={styles.sheetHeader}>
								<Dialog.Title className={styles.sheetTitle}>
									{label}
								</Dialog.Title>
							</div>
							<Dialog.Description className={styles.hidden}>
								Source details
							</Dialog.Description>
							<div className={styles.sheetBody}>
								<SourcePopoverView model={model} actions={actions} />
							</div>
							<div className={styles.sheetFooter}>
								<Dialog.Close asChild>
									<button type="button" className={styles.done}>
										Done
									</button>
								</Dialog.Close>
							</div>
						</Dialog.Content>
					</Dialog.Portal>
				</Dialog.Root>
			</>
		);
	return (
		<Popover.Root open={open} onOpenChange={onOpenChange}>
			<Popover.Anchor asChild>{chip}</Popover.Anchor>
			<Popover.Portal>
				<Popover.Content
					className={styles.popover}
					side="bottom"
					align="start"
					sideOffset={6}
					collisionPadding={12}
					aria-label={label}
					onCloseAutoFocus={onCloseAutoFocus}
				>
					<SourcePopoverView model={model} actions={actions} />
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
};
