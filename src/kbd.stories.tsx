import type { Meta, StoryObj } from "@storybook/react-vite";
import { Kbd } from "./kbd";

const meta: Meta<typeof Kbd> = {
	title: "Kbd",
	component: Kbd,
};

export default meta;

type Story = StoryObj<typeof Kbd>;

export const Default: Story = { args: { children: "K" } };

export const Combination: Story = {
	render: () => (
		<p className="flex items-center gap-1 text-sm">
			Search with <Kbd>⌘</Kbd>
			<Kbd>K</Kbd>
		</p>
	),
};

export const Keys: Story = {
	render: () => (
		<div className="flex flex-wrap items-center gap-2">
			{["Esc", "Enter", "Tab", "Shift", "Alt", "↑", "↓", "PgUp"].map((key) => (
				<Kbd key={key}>{key}</Kbd>
			))}
		</div>
	),
};
