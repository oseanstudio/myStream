import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./badge";

const meta: Meta<typeof Badge> = {
	title: "badge/Badge",
	component: Badge,
	argTypes: {
		variant: {
			control: "select",
			options: [
				"default",
				"primary",
				"secondary",
				"outline",
				"success",
				"warn",
				"error",
			],
		},
		size: {
			control: "select",
			options: ["sm", "default"],
		},
		dot: { control: "boolean" },
		pulse: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof Badge>;

export const Default: Story = { args: { children: "Badge" } };

export const Variants: Story = {
	render: () => (
		<div className="flex flex-wrap items-center gap-2">
			<Badge>Default</Badge>
			<Badge variant="primary">Primary</Badge>
			<Badge variant="secondary">Secondary</Badge>
			<Badge variant="outline">Outline</Badge>
			<Badge variant="success">Success</Badge>
			<Badge variant="warn">Warn</Badge>
			<Badge variant="error">Error</Badge>
		</div>
	),
};

export const Sizes: Story = {
	render: () => (
		<div className="flex items-center gap-2">
			<Badge size="sm">Small</Badge>
			<Badge size="default">Default</Badge>
		</div>
	),
};

export const WithDot: Story = {
	render: () => (
		<div className="flex flex-wrap items-center gap-2">
			<Badge dot variant="success">
				Online
			</Badge>
			<Badge dot variant="warn">
				Degraded
			</Badge>
			<Badge dot variant="error">
				Offline
			</Badge>
		</div>
	),
};

export const PulsingDot: Story = {
	args: { children: "Live", dot: true, pulse: true, variant: "error" },
};
