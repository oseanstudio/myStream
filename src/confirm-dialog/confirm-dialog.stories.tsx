import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnimatedButton, Button } from "@unom/ui/button";
import { Toaster, toast } from "@unom/ui/toast";
import { useState } from "react";
import { MenuItem, RowMenu } from "../menu";
import { ConfirmDialog, DialogsProvider, useDialogs } from "./index";

const meta: Meta<typeof ConfirmDialog> = {
	title: "confirm-dialog/ConfirmDialog",
	component: ConfirmDialog,
};

export default meta;

type Story = StoryObj<typeof ConfirmDialog>;

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

export const Default: Story = {
	render: () => (
		<ConfirmDialog
			trigger={<Button>Rescan library</Button>}
			title="Rescan the library?"
			description="A full rescan can take a few minutes on large sources."
			confirmLabel="Rescan"
			onConfirm={() => wait(1200)}
		/>
	),
};

export const Destructive: Story = {
	render: () => (
		<ConfirmDialog
			trigger={<Button variant="destructive">Remove source</Button>}
			title="Remove this source?"
			description="Its entries disappear from the library on the next sync. Files on disk are untouched."
			confirmLabel="Remove"
			destructive
			onConfirm={() => wait(1200)}
		/>
	),
};

export const RejectingKeepsOpen: Story = {
	render: () => (
		<>
			<ConfirmDialog
				trigger={<Button>Confirm (fails)</Button>}
				title="This one always fails"
				description="The promise rejects after a second — the dialog stays open and the buttons re-enable so the user can retry."
				onConfirm={async () => {
					await wait(1000);
					toast.error("Something went wrong");
					throw new Error("nope");
				}}
			/>
			<Toaster position="top-right" />
		</>
	),
};

export const Controlled: Story = {
	render: () => {
		const [open, setOpen] = useState(false);
		return (
			<div className="flex items-center gap-3">
				<AnimatedButton onClick={() => setOpen(true)}>
					Open (controlled)
				</AnimatedButton>
				<span className="text-main/60 text-sm">open: {String(open)}</span>
				<ConfirmDialog
					open={open}
					onOpenChange={setOpen}
					title="Controlled dialog"
					description="No trigger — visibility is driven from outside."
					onConfirm={() => wait(800)}
				/>
			</div>
		);
	},
};

const labels = { cancel: "Cancel", confirm: "Confirm", save: "Save" };

const Asker = () => {
	const { confirm, promptText } = useDialogs();
	const [answer, setAnswer] = useState("");
	return (
		<div className="flex items-center gap-3">
			<Button
				variant="destructive"
				onClick={async () =>
					setAnswer(
						String(
							await confirm({
								title: "Remove this note?",
								description: "It can't be brought back",
								confirmLabel: "Remove",
								destructive: true,
							}),
						),
					)
				}
			>
				Remove
			</Button>
			<Button
				variant="outline"
				onClick={async () =>
					setAnswer(
						String(
							await promptText({
								title: "Rename",
								label: "Name",
								defaultValue: "Notes",
							}),
						),
					)
				}
			>
				Rename
			</Button>
			<RowMenu label="More">
				<MenuItem
					onSelect={async () =>
						setAnswer(String(await confirm({ title: "Archive this note?" })))
					}
				>
					Archive
				</MenuItem>
			</RowMenu>
			<span className="text-muted-foreground text-sm">answer: {answer}</span>
		</div>
	);
};

/** `useDialogs()`: `confirm` and `promptText` as promises, drawn as this dialog. */
export const Promises: Story = {
	render: () => (
		<DialogsProvider labels={labels}>
			<Asker />
		</DialogsProvider>
	),
};
