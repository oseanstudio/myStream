import type { Meta, StoryObj } from "@storybook/react-vite";
import { InDialog } from "../.storybook/story-frame";
import { Button } from "./button";
import {
	Popover,
	PopoverClose,
	PopoverContent,
	PopoverTrigger,
} from "./popover";

const meta: Meta<typeof Popover> = {
	title: "Popover",
	component: Popover,
};

export default meta;

type Story = StoryObj<typeof Popover>;

const Panel = () => (
	<PopoverContent className="flex flex-col gap-2">
		<p className="font-medium">Invoice reminder</p>
		<p className="text-muted-foreground text-xs">
			Sent three days before the due date.
		</p>
		<PopoverClose asChild>
			<Button size="sm" variant="outline" className="self-end">
				Close
			</Button>
		</PopoverClose>
	</PopoverContent>
);

export const Default: Story = {
	render: () => (
		<div className="p-6">
			<Popover>
				<PopoverTrigger asChild>
					<Button variant="outline">Open</Button>
				</PopoverTrigger>
				<Panel />
			</Popover>
		</div>
	),
};

/** Open from the start, to look at the surface. */
export const Open: Story = {
	render: () => (
		<div className="p-6">
			<Popover defaultOpen>
				<PopoverTrigger asChild>
					<Button variant="outline">Open</Button>
				</PopoverTrigger>
				<Panel />
			</Popover>
		</div>
	),
};

/** The panel sits on the select menu's layer, so it opens above a dialog and is not clipped by it. */
export const InADialog: Story = {
	render: () => (
		<InDialog title="Remind the customer">
			<Popover defaultOpen>
				<PopoverTrigger asChild>
					<Button variant="outline" className="self-start">
						Reminder
					</Button>
				</PopoverTrigger>
				<Panel />
			</Popover>
		</InDialog>
	),
};

export const Aligned: Story = {
	render: () => (
		<div className="flex justify-end p-6">
			<Popover defaultOpen>
				<PopoverTrigger asChild>
					<Button variant="outline">End aligned</Button>
				</PopoverTrigger>
				<PopoverContent align="end" className="w-48">
					Aligned to the trigger's end edge.
				</PopoverContent>
			</Popover>
		</div>
	),
};
