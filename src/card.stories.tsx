import type { Meta, StoryObj } from "@storybook/react-vite";
import Card, {
	AnimatedCard,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "./card";

const meta: Meta<typeof Card> = {
	title: "card/Card",
	component: Card,
	argTypes: {
		padding: { control: "boolean" },
		interactive: { control: "boolean" },
		muted: { control: "boolean" },
		colorVariant: { control: "select", options: ["default", "accent"] },
		ring: { control: "select", options: ["default", "soft"] },
	},
};

export default meta;

type Story = StoryObj<typeof Card>;

export const Default: Story = {
	args: {
		children: (
			<>
				<h3>Card title</h3>
				<p>Some content inside a card.</p>
			</>
		),
	},
};

export const Interactive: Story = {
	args: {
		interactive: true,
		children: (
			<>
				<h3>Hover me</h3>
				<p>This card highlights on hover.</p>
			</>
		),
	},
};

export const Accent: Story = {
	args: {
		colorVariant: "accent",
		children: (
			<>
				<h3>Accent card</h3>
				<p>Uses the neutral-accent background.</p>
			</>
		),
	},
};

export const Muted: Story = {
	args: {
		muted: true,
		children: (
			<>
				<h3>Muted ring</h3>
				<p>Lower-emphasis variant.</p>
			</>
		),
	},
};

export const Nested: Story = {
	render: () => (
		<Card>
			<h3>Outer</h3>
			<Card>
				<h4>Inner</h4>
				<p>Border radius shrinks at deeper nesting.</p>
				<Card>
					<h5>Inner-inner</h5>
				</Card>
			</Card>
		</Card>
	),
};

/** `ring="soft"` with the parts owning the inset (`padding={false}`). */
export const SoftWithParts: Story = {
	render: () => (
		<AnimatedCard padding={false} ring="soft" className="max-w-lg">
			<CardHeader>
				<CardTitle>Sign-in methods</CardTitle>
				<CardDescription>
					The ways you can sign in to this account
				</CardDescription>
			</CardHeader>
			<CardContent>
				<p className="text-sm">GitHub, Discord</p>
			</CardContent>
			<CardFooter>
				<p className="text-sm text-muted-foreground">Footer</p>
			</CardFooter>
		</AnimatedCard>
	),
};
