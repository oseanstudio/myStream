import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Textarea } from "./textarea";

const meta: Meta<typeof Textarea> = {
	title: "form/Textarea",
	component: Textarea,
	decorators: [
		(Story) => (
			<div className="w-80">
				<Story />
			</div>
		),
	],
};

export default meta;

type Story = StoryObj<typeof Textarea>;

export const Default: Story = { args: { placeholder: "Note to the customer" } };

export const Disabled: Story = {
	args: { disabled: true, defaultValue: "Locked" },
};

/** Opt-in `autosize`: grows with what is typed, up to `maxRows` (here 6), then scrolls. */
export const Autosize: Story = {
	render: () => {
		const [value, setValue] = useState(
			"Type a few lines.\n\nIt grows as you go.",
		);
		return (
			<Textarea
				autosize
				maxRows={6}
				aria-label="Note"
				value={value}
				onChange={(e) => setValue(e.target.value)}
			/>
		);
	},
};

export const AutosizeLong: Story = {
	render: () => (
		<Textarea
			autosize
			maxRows={4}
			aria-label="Note"
			defaultValue={Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join(
				"\n",
			)}
		/>
	),
};

export const AutosizeUncapped: Story = {
	render: () => (
		<Textarea
			autosize
			aria-label="Note"
			defaultValue={Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join(
				"\n",
			)}
		/>
	),
};
