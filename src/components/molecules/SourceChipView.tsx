import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import type { ReactNode } from "react";
import type {
	SnapshotStatus,
	SourceId,
	UnmatchedSourceEntry,
} from "@/bindings";
import { HardcoverLogo } from "@/components/icons/HardcoverLogo";
import { InlineLink, Spinner } from "@/components/ui";
import { formatCount } from "@/lib/book-count";
import { formatRelativeTime } from "@/lib/shelf-sources";
import styles from "./SourceChip.module.css";

export interface SourcePopoverModel {
	source: SourceId;
	feedName: string;
	feedWebUrl: string | null;
	accountName: string | null;
	fetchedAt: number | null;
	/** Null while a newly chosen source has no snapshot yet. */
	status: SnapshotStatus | null;
	errorMessage: string | null;
	prepareError: string | null;
	unmatched: readonly UnmatchedSourceEntry[];
	loading: boolean;
	refreshing: boolean;
	refreshError: string | null;
	/** Unix seconds, for the relative "updated" time. */
	now: number;
}

export interface SourcePopoverActions {
	onRefresh: () => void;
	onReplaceKey: () => void;
	onRetry: () => void;
	onRemove: () => void;
}

export interface SourceChipViewProps {
	model: SourcePopoverModel;
	actions: SourcePopoverActions;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCloseAutoFocus?: (event: Event) => void;
	phone: boolean;
	/** A row of an applied list, × at its end; a phone's chips always are. */
	row?: boolean;
}

const unmatchedLabel = (count: number): string =>
	count === 1
		? "1 book isn't in this library"
		: `${formatCount(count)} books aren't in this library`;

const errorTone = (model: SourcePopoverModel): boolean =>
	model.prepareError !== null ||
	model.status === "failed" ||
	model.status === "stale";

const RemoveGlyph = () => (
	<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
		<path
			d="m2 2 6 6M8 2 2 8"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
		/>
	</svg>
);

export const SourcePopoverView = ({
	model,
	actions,
}: {
	model: SourcePopoverModel;
	actions: SourcePopoverActions;
}) => {
	const failed =
		model.status === "stale" || model.status === "failed" ? model.status : null;
	const problem =
		model.prepareError ??
		(failed === null
			? null
			: (model.errorMessage ??
				(failed === "stale"
					? "The API key stopped working."
					: "The last refresh failed.")));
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
	}
	const metaText =
		metaParts.length > 0 ? (
			<span>
				{metaParts.map((part, index) => (
					<FragmentPart key={part.key} index={index} part={part.content} />
				))}
			</span>
		) : null;
	const showMeta = model.loading || model.status !== null || problem === null;
	return (
		<>
			<div className={styles.feedLine}>
				<HardcoverLogo size={14} className={styles.popoverLogo} />
				{model.feedWebUrl !== null ? (
					<InlineLink
						href={model.feedWebUrl}
						isExternal
						className={styles.feedLink}
					>
						{model.feedName}
					</InlineLink>
				) : (
					<span className={styles.feedName}>{model.feedName}</span>
				)}
			</div>
			{showMeta && (
				<div className={styles.metaLine}>
					<p className={styles.meta}>
						{model.loading ? "Fetching…" : (metaText ?? "Not updated yet")}
					</p>
					{model.status !== null && (
						<button
							type="button"
							className={styles.metaButton}
							disabled={model.refreshing || model.loading}
							onClick={actions.onRefresh}
						>
							{model.refreshing || model.loading ? "Refreshing…" : "Refresh"}
						</button>
					)}
				</div>
			)}
			{model.refreshError !== null && (
				<p className={styles.refreshError} role="alert">
					{model.refreshError}
				</p>
			)}
			{problem !== null && (
				<div className={styles.problem}>
					<span className={styles.problemText}>{problem}</span>
					<span className={styles.problemActions}>
						{failed === "stale" && (
							<button
								type="button"
								className={styles.replaceKey}
								onClick={actions.onReplaceKey}
							>
								Replace key…
							</button>
						)}
						<button
							type="button"
							className={styles.retry}
							disabled={model.loading || model.refreshing}
							onClick={actions.onRetry}
						>
							Retry
						</button>
					</span>
				</div>
			)}
			{model.status !== null && model.unmatched.length > 0 && (
				<details className={styles.unmatchedDetails}>
					<summary className={styles.unmatchedSummary}>
						{unmatchedLabel(model.unmatched.length)}
					</summary>
					<ul className={styles.unmatched}>
						{model.unmatched.map((entry) => (
							<li key={entry.entryId} className={styles.unmatchedRow}>
								<span className={styles.unmatchedText}>
									{entry.title}
									{entry.authors[0] !== undefined
										? ` — ${entry.authors[0]}`
										: ""}
								</span>
							</li>
						))}
					</ul>
				</details>
			)}
		</>
	);
};

const FragmentPart = ({ index, part }: { index: number; part: ReactNode }) => (
	<>
		{index > 0 && ", "}
		{part}
	</>
);

export const SourceChipView = ({
	model,
	actions,
	open,
	onOpenChange,
	onCloseAutoFocus,
	phone,
	row = false,
}: SourceChipViewProps) => {
	const label = model.feedName;
	const chip = (
		// biome-ignore lint/a11y/useSemanticElements: a group of a chip's parts, not a form's fieldset.
		<span
			role="group"
			aria-label={`${label} source`}
			className={styles.chipGroup}
			data-row={phone || row || undefined}
			data-phone={phone || undefined}
			data-error={errorTone(model) || undefined}
		>
			<button
				type="button"
				className={styles.chipMain}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-busy={model.loading || undefined}
				onClick={() => onOpenChange(!open)}
			>
				<span className={styles.chipGlyph}>
					{model.loading ? (
						<Spinner size={12} aria-label="Loading" />
					) : (
						<HardcoverLogo size={12} />
					)}
				</span>
				<span className={styles.chipLabel}>{label}</span>
			</button>
			<button
				type="button"
				className={styles.chipRemove}
				aria-label={`Remove ${label} source`}
				onClick={actions.onRemove}
			>
				<RemoveGlyph />
			</button>
		</span>
	);
	return (
		<SourceDetails
			title={label}
			anchor={chip}
			open={open}
			onOpenChange={onOpenChange}
			onCloseAutoFocus={onCloseAutoFocus}
			phone={phone}
		>
			<SourcePopoverView model={model} actions={actions} />
		</SourceDetails>
	);
};

export interface SourceDetailsProps {
	title: string;
	/** What the popover hangs from: a source's chip, or the shelf's indicator. */
	anchor: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCloseAutoFocus?: (event: Event) => void;
	phone: boolean;
	children: ReactNode;
}

/**
 * Where a source's details show: a popover under its anchor, or on a
 * phone a sheet with Done.
 */
export const SourceDetails = ({
	title,
	anchor,
	open,
	onOpenChange,
	onCloseAutoFocus,
	phone,
	children,
}: SourceDetailsProps) => {
	if (phone)
		return (
			<>
				{anchor}
				<Dialog.Root open={open} onOpenChange={onOpenChange}>
					<Dialog.Portal>
						<Dialog.Overlay className={styles.scrim} />
						<Dialog.Content
							className={styles.sheet}
							onCloseAutoFocus={onCloseAutoFocus}
						>
							<div className={styles.sheetHeader}>
								<Dialog.Title className={styles.sheetTitle}>
									{title}
								</Dialog.Title>
							</div>
							<Dialog.Description className={styles.hidden}>
								Source details
							</Dialog.Description>
							<div className={styles.sheetBody}>{children}</div>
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
			<Popover.Anchor asChild>{anchor}</Popover.Anchor>
			<Popover.Portal>
				<Popover.Content
					className={styles.popover}
					side="bottom"
					align="start"
					sideOffset={6}
					collisionPadding={12}
					aria-label={title}
					onCloseAutoFocus={onCloseAutoFocus}
				>
					{children}
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
};
