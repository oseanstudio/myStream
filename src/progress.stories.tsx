import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { Progress } from "./progress";

const meta: Meta<typeof Progress> = {
	title: "Progress",
	component: Progress,
	args: { label: "Importing invoices" },
	decorators: [
		(Story) => (
			<div className="w-72">
				<Story />
			</div>
		),
	],
};

export default meta;

type Story = StoryObj<typeof Progress>;

export const Half: Story = { args: { value: 0.5 } };

export const Empty: Story = { args: { value: 0 } };

export const Complete: Story = { args: { value: 1 } };

/** No value: the bar only says that something is happening. */
export const Indeterminate: Story = { args: { value: null } };

export const Advancing: Story = {
	render: (args) => {
		const [value, setValue] = useState(0);
		useEffect(() => {
			const id = setInterval(
				() => setValue((v) => (v >= 1 ? 0 : v + 0.1)),
				700,
			);
			return () => clearInterval(id);
		}, []);
		return <Progress {...args} value={value} />;
	},
};
