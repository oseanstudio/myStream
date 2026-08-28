import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { Toaster, toast } from "./toast";

const meta: Meta<typeof Toaster> = {
	title: "toast/Toast",
	component: Toaster,
};

export default meta;

type Story = StoryObj<typeof Toaster>;

export const Default: Story = {
	render: () => (
		<div className="flex flex-wrap gap-2">
			<Toaster />
			<Button onClick={() => toast("Hello from a toast")}>Message</Button>
			<Button
				variant="outline"
				onClick={() => toast.success("Saved successfully")}
			>
				Success
			</Button>
			<Button
				variant="destructive"
				onClick={() => toast.error("Something went wrong")}
			>
				Error
			</Button>
			<Button variant="secondary" onClick={() => toast.info("Heads up")}>
				Info
			</Button>
			<Button variant="ghost" onClick={() => toast.warning("Careful now")}>
				Warning
			</Button>
		</div>
	),
};

export const WithDescription: Story = {
	render: () => (
		<>
			<Toaster />
			<Button
				onClick={() =>
					toast("Event created", {
						description: "Friday, March 21st at 1:57pm",
					})
				}
			>
				Show toast
			</Button>
		</>
	),
};

export const WithAction: Story = {
	render: () => (
		<>
			<Toaster />
			<Button
				onClick={() =>
					toast("File moved to trash", {
						action: {
							label: "Undo",
							onClick: () => toast.success("Restored"),
						},
					})
				}
			>
				Move to trash
			</Button>
		</>
	),
};

// Not `Promise` — that shadows the global inside this module.
export const PromiseToast: Story = {
	name: "Promise",
	render: () => (
		<>
			<Toaster />
			<Button
				onClick={() =>
					toast.promise(
						new globalThis.Promise<{ name: string }>((resolve) =>
							setTimeout(() => resolve({ name: "report.pdf" }), 1500),
						),
						{
							loading: "Uploading...",
							success: (data) => `${(data as { name: string }).name} uploaded`,
							error: "Upload failed",
						},
					)
				}
			>
				Upload
			</Button>
		</>
	),
};
