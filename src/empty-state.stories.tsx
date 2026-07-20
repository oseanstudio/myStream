import type { Meta, StoryObj } from "@storybook/react-vite";
import { Inbox, ServerCrash } from "lucide-react";
import { useState } from "react";
import { Button } from "./button";
import { EmptyState } from "./empty-state";

const meta: Meta<typeof EmptyState> = {
	title: "empty-state/EmptyState",
	component: EmptyState,
	argTypes: {
		variant: {
			control: "select",
			options: ["default", "error"],
		},
	},
};

export default meta;

type Story = StoryObj<typeof EmptyState>;

export const Default: Story = {
	args: {
		icon: Inbox,
		title: "No games yet",
		description:
			"Games you add to your library will show up here. Start by scanning a folder.",
	},
};

export const WithAction: Story = {
	render: () => (
		<EmptyState
			icon={Inbox}
			title="No games yet"
			description="Games you add to your library will show up here."
			action={<Button size="sm">Add a game</Button>}
		/>
	),
};

export const ErrorVariant: Story = {
	args: {
		icon: ServerCrash,
		title: "Could not reach the host",
		description: "Check that the host is awake and on the same network.",
		variant: "error",
	},
};

export const TitleOnly: Story = {
	args: { title: "Nothing here" },
};

export const ReplayEntrance: Story = {
	render: () => {
		const [nonce, setNonce] = useState(0);
		return (
			<div className="flex flex-col items-start gap-3">
				<Button size="sm" onClick={() => setNonce((n) => n + 1)}>
					Replay enter
				</Button>
				<EmptyState
					key={nonce}
					icon={Inbox}
					title="No games yet"
					description="Games you add to your library will show up here."
					action={<Button size="sm">Add a game</Button>}
					className="w-96"
				/>
			</div>
		);
	},
};
