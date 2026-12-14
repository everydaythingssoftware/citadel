import type { Meta, StoryObj } from "@storybook/react";
import type { ContextMenuEntry } from "./ContextMenu";
import { MenuButton } from "./MenuButton";

const log = (label: string) => () => console.log(label);

const ITEMS: ContextMenuEntry[] = [
	{ id: "update", label: "Update Shelf", onSelect: log("Update Shelf") },
	{ id: "revert", label: "Revert", onSelect: log("Revert") },
	{ type: "separator", id: "s1" },
	{
		id: "save-as-new",
		label: "Save as New Shelf…",
		onSelect: log("Save as New Shelf…"),
	},
];

const meta: Meta<typeof MenuButton> = {
	title: "Components/UI/MenuButton",
	component: MenuButton,
	args: { items: ITEMS, menuLabel: "Shelf changes", children: "Edited" },
};
export default meta;

type Story = StoryObj<typeof MenuButton>;

/**
 * Click it, or focus it and press Return, Space or Down Arrow. The arrows
 * move through the menu, Escape closes it, and a second click on the
 * button closes it too. Focus comes back to the button.
 */
export const Default: Story = {};

/** Beside a heading, as a changed shelf's page has it. */
export const BesideAName: Story = {
	render: (args) => (
		<div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
			<span
				style={{
					fontFamily: "var(--ctd-font-serif)",
					fontSize: "var(--ctd-text-large-title)",
					lineHeight: "var(--ctd-leading-large-title)",
				}}
			>
				Unread sci-fi
			</span>
			<MenuButton {...args} />
		</div>
	),
};

/** At the window's right edge: the menu slides left to stay on screen. */
export const AtTheEdge: Story = {
	render: (args) => (
		<div style={{ display: "flex", justifyContent: "flex-end" }}>
			<MenuButton {...args} />
		</div>
	),
};
