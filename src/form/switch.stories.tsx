import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Switch } from "./switch";

const meta: Meta<typeof Switch> = {
	title: "form/Switch",
	component: Switch,
	argTypes: {
		disabled: { control: "boolean" },
		defaultChecked: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof Switch>;

export const Default: Story = {};

export const DefaultChecked: Story = { args: { defaultChecked: true } };

export const Disabled: Story = { args: { disabled: true } };

export const Controlled: Story = {
	render: () => {
		const [checked, setChecked] = useState(false);
		return (
			<label className="flex items-center gap-2 text-sm">
				<Switch checked={checked} onCheckedChange={setChecked} />
				Notifications — {checked ? "on" : "off"}
			</label>
		);
	},
};

export const WithLabel: Story = {
	render: () => (
		<label className="flex items-center gap-2 text-sm">
			<Switch defaultChecked />
			Enable sound effects
		</label>
	),
};
