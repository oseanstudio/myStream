import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "../badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../card";
import { Button } from "./index";

const meta: Meta<typeof Button> = {
	title: "house/Primitives",
	component: Button,
};

export default meta;

type Story = StoryObj<typeof Button>;

/** Outline and ghost hover with the primary wash; disabled stays at half opacity. */
export const Buttons: Story = {
	render: () => (
		<div className="flex flex-wrap items-center gap-2">
			<Button>Save</Button>
			<Button variant="outline">Cancel</Button>
			<Button variant="ghost">Edit</Button>
			<Button variant="destructive">Delete</Button>
			<Button disabled>Busy</Button>
		</div>
	),
};

export const Badges: Story = {
	render: () => (
		<div className="flex flex-wrap items-center gap-2">
			<Badge>Default</Badge>
			<Badge variant="secondary">Secondary</Badge>
			<Badge variant="success">Success</Badge>
			<Badge variant="warn">Warn</Badge>
			<Badge variant="error">Error</Badge>
		</div>
	),
};

/** The soft ring; the parts own the inset. */
export const Cards: Story = {
	render: () => (
		<Card className="max-w-lg">
			<CardHeader>
				<CardTitle>Sessions</CardTitle>
				<CardDescription>Where this account is signed in</CardDescription>
			</CardHeader>
			<CardContent className="text-sm">This device</CardContent>
		</Card>
	),
};
