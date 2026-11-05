import type { Meta, StoryObj } from "@storybook/react-vite";
import { Heart } from "lucide-react";
import { AnimatedButton, Button } from "./button";

const meta: Meta<typeof Button> = {
	title: "button/Button",
	component: Button,
	argTypes: {
		variant: {
			control: "select",
			options: [
				"default",
				"destructive",
				"outline",
				"secondary",
				"ghost",
				"link",
			],
		},
		size: {
			control: "select",
			options: ["default", "sm", "lg", "icon"],
		},
		wash: { control: "boolean" },
		disabled: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof Button>;

export const Default: Story = { args: { children: "Click me" } };

export const Destructive: Story = {
	args: { children: "Delete", variant: "destructive" },
};

export const Outline: Story = {
	args: { children: "Outline", variant: "outline" },
};

export const Secondary: Story = {
	args: { children: "Secondary", variant: "secondary" },
};

export const Ghost: Story = { args: { children: "Ghost", variant: "ghost" } };

export const Link: Story = { args: { children: "Link", variant: "link" } };

export const WithIcon: Story = {
	args: {
		children: (
			<>
				<Heart /> Favorite
			</>
		),
	},
};

export const Sizes: Story = {
	render: () => (
		<div className="flex items-center gap-2">
			<Button size="sm">Small</Button>
			<Button size="default">Default</Button>
			<Button size="lg">Large</Button>
			<Button size="icon" aria-label="Heart">
				<Heart />
			</Button>
		</div>
	),
};

export const Animated: StoryObj<typeof AnimatedButton> = {
	render: (args) => <AnimatedButton {...args}>Animated</AnimatedButton>,
};

/** Outline and ghost with `wash`: hover shows a primary tint under main text. */
export const Wash: Story = {
	render: () => (
		<div className="flex items-center gap-2">
			<AnimatedButton variant="outline" wash>
				Outline
			</AnimatedButton>
			<AnimatedButton variant="ghost" wash>
				Ghost
			</AnimatedButton>
		</div>
	),
};

/** A disabled animated button stays at half opacity after its entrance settles. */
export const AnimatedDisabled: StoryObj<typeof AnimatedButton> = {
	render: () => <AnimatedButton disabled>Disabled</AnimatedButton>,
};
