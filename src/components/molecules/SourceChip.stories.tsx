import type { Meta, StoryObj } from "@storybook/react";
import type { ReactNode } from "react";
import { PlatformProvider } from "@/lib/platform/context";
import { createWebPlatform } from "@/lib/platform/create";
import styles from "./SourceChip.module.css";
import {
	SourceChipView,
	SourcePopoverView,
	type SourcePopoverModel,
} from "./SourceChipView";

const NOW = 1_800_000_000;
const noop = () => {};
const actions = {
	onRefresh: noop,
	onReplaceKey: noop,
	onRetry: noop,
	onRemove: noop,
};

const baseModel = (
	overrides: Partial<SourcePopoverModel> = {},
): SourcePopoverModel => ({
	source: "hardcover",
	feedName: "Want to read",
	feedWebUrl: "https://hardcover.app/@reader/books/want-to-read",
	accountName: "reader",
	fetchedAt: NOW - 2 * 60 * 60,
	status: "ok",
	errorMessage: null,
	prepareError: null,
	unmatched: [
		{
			entryId: "1",
			title: "Predictably Irrational",
			authors: ["Dan Ariely"],
			addedAt: null,
			position: 0,
			webUrl: "https://hardcover.app/books/predictably-irrational",
		},
		{
			entryId: "2",
			title: "American War",
			authors: ["Omar El Akkad"],
			addedAt: null,
			position: 1,
			webUrl: "https://hardcover.app/books/american-war",
		},
	],
	loading: false,
	refreshing: false,
	refreshError: null,
	now: NOW,
	...overrides,
});

const Frame = ({ children }: { children: ReactNode }) => (
	<PlatformProvider value={createWebPlatform()}>
		<div style={{ display: "flex", gap: 18, alignItems: "flex-start" }}>
			{children}
		</div>
	</PlatformProvider>
);

const PopoverStory = ({ model }: { model: SourcePopoverModel }) => (
	<Frame>
		<SourceChipView
			model={model}
			actions={actions}
			open={false}
			onOpenChange={noop}
			phone={false}
		/>
		<div className={styles.popover}>
			<SourcePopoverView model={model} actions={actions} />
		</div>
	</Frame>
);

const meta: Meta<typeof PopoverStory> = {
	title: "Components/Molecules/SourceChip",
	component: PopoverStory,
};
export default meta;

type Story = StoryObj<typeof PopoverStory>;

export const Chip: Story = {
	render: () => (
		<Frame>
			<SourceChipView
				model={baseModel()}
				actions={actions}
				open={false}
				onOpenChange={noop}
				phone={false}
			/>
		</Frame>
	),
};

export const Ok: Story = {
	args: { model: baseModel() },
};

export const Stale: Story = {
	args: {
		model: baseModel({
			status: "stale",
			errorMessage: "Hardcover rejected the API key. Replace it in Settings.",
		}),
	},
};

export const Failed: Story = {
	args: {
		model: baseModel({
			status: "failed",
			errorMessage: "Hardcover is rate limiting requests — try again in 60s.",
		}),
	},
};

export const Loading: Story = {
	args: { model: baseModel({ loading: true }) },
};

export const Refreshing: Story = {
	args: { model: baseModel({ refreshing: true }) },
};

export const Capped: Story = {
	args: {
		model: baseModel({
			refreshError: "You can refresh again in about 10 minutes.",
		}),
	},
};

export const PrepareFailed: Story = {
	args: {
		model: baseModel({
			status: null,
			fetchedAt: null,
			accountName: null,
			prepareError: "Couldn't reach Hardcover",
			unmatched: [],
		}),
	},
};
