import type { Meta, StoryObj } from "@storybook/react-vite";
import { InDialog } from "../.storybook/story-frame";
import { Button } from "./button";
import { Kbd } from "./kbd";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "./tooltip";

const meta: Meta<typeof Tooltip> = {
	title: "Tooltip",
	component: Tooltip,
	decorators: [
		(Story) => (
			<TooltipProvider delayDuration={0}>
				<Story />
			</TooltipProvider>
		),
	],
};

export default meta;

type Story = StoryObj<typeof Tooltip>;

export const Default: Story = {
	render: () => (
		<div className="p-16">
			<Tooltip>
				<TooltipTrigger asChild>
					<Button variant="outline">Hover or focus me</Button>
				</TooltipTrigger>
				<TooltipContent>Download as PDF</TooltipContent>
			</Tooltip>
		</div>
	),
};

export const Open: Story = {
	render: () => (
		<div className="p-16">
			<Tooltip open>
				<TooltipTrigger asChild>
					<Button variant="outline">Download</Button>
				</TooltipTrigger>
				<TooltipContent>
					Download as PDF <Kbd className="ms-1">⌘</Kbd>
					<Kbd>D</Kbd>
				</TooltipContent>
			</Tooltip>
		</div>
	),
};

/** Its layer is above the dialog's and a popover's. */
export const AboveADialog: Story = {
	render: () => (
		<InDialog title="Delete the invoice?">
			<div className="pt-10">
				<Tooltip open>
					<TooltipTrigger asChild>
						<Button variant="outline">Delete</Button>
					</TooltipTrigger>
					<TooltipContent>This cannot be undone</TooltipContent>
				</Tooltip>
			</div>
		</InDialog>
	),
};
