import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "./index";

const meta: Meta<typeof DialogContent> = {
	title: "dialog/Dialog",
	component: DialogContent,
};

export default meta;

type Story = StoryObj<typeof DialogContent>;

/** Centred over the overlay; header, body and footer arrive one after another. */
export const Default: Story = {
	render: () => (
		<Dialog>
			<DialogTrigger asChild>
				<Button>Open</Button>
			</DialogTrigger>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>Download your data</DialogTitle>
					<DialogDescription>
						One file with everything this account holds
					</DialogDescription>
				</DialogHeader>
				<p className="text-sm">It is ready in a few seconds.</p>
				<DialogFooter>
					<DialogClose asChild>
						<Button variant="outline">Cancel</Button>
					</DialogClose>
					<Button>Download</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	),
};
